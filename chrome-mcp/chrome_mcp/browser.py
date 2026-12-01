"""Browser and page tools built on the Chrome DevTools Protocol."""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import tempfile
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from . import cdp
from .cdp import CdpError, CDPClient
from .protocol import RpcError, log

# Shared helpers injected before every evaluate() call.
_HELPERS_JS = r"""
const __visible = (el) => {
  if (!el || !el.getBoundingClientRect) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
};
const __ref = (el) => {
  if (!el || el.nodeType !== 1) return 'body';
  if (el === document.body) return 'body';
  if (el === document.documentElement) return 'html';
  if (el.id) return '#' + CSS.escape(el.id);
  const testId = el.getAttribute('data-testid');
  if (testId) return '[data-testid="' + CSS.escape(testId) + '"]';
  const name = el.getAttribute('name');
  if (name) return el.tagName.toLowerCase() + '[name="' + CSS.escape(name) + '"]';
  const aria = el.getAttribute('aria-label');
  if (aria) return el.tagName.toLowerCase() + '[aria-label="' + CSS.escape(aria) + '"]';
  const parts = [];
  let node = el;
  while (node && node.nodeType === 1 && node !== document.body && parts.length < 6) {
    let part = node.tagName.toLowerCase();
    const parent = node.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
      if (siblings.length > 1) part += ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')';
    }
    parts.unshift(part);
    node = parent;
  }
  return parts.length ? parts.join(' > ') : 'body';
};
"""


# --------------------------------------------------------------------------
# Connection management
# --------------------------------------------------------------------------
class Browser:
    """Owns the single DevTools connection shared by every tool call."""

    def __init__(self) -> None:
        self.port = int(os.environ.get("CHROME_MCP_PORT") or cdp.DEFAULT_PORT)
        self._client: Optional[CDPClient] = None
        self._launched: Optional[subprocess.Popen] = None
        self._enabled: set = set()
        self._console: List[Dict[str, Any]] = []
        self._console_lock = threading.Lock()
        # Launch options from the last successful chrome_launch, reused when the
        # connection drops so a reconnect restarts the same isolated profile
        # instead of clashing with the user's daily Chrome.
        self._launch_options: Dict[str, Any] = {}

    # -- connect / launch --------------------------------------------------
    def client(self, auto_launch: bool = True) -> CDPClient:
        """Return a live DevTools connection, reconnecting when it went stale.

        The server is long-lived, but Chrome drops the browser WebSocket when
        it restarts or when the last page closes. A cached client that is
        closed is discarded and rebuilt instead of surfacing
        "DevTools connection is closed" to the agent.
        """
        if self._client is not None:
            if not self._client.is_closed:
                return self._client
            log("cached DevTools connection is closed; reconnecting")
            self._reset()

        try:
            cdp.version(self.port)
        except cdp.ChromeUnreachable:
            if not auto_launch:
                raise
            self.launch(**self._launch_options)
        self._client = CDPClient(self.port)
        return self._client

    def _reset(self) -> None:
        """Forget the client and per-target state after a disconnect."""
        client, self._client = self._client, None
        if client is not None:
            try:
                client.close()
            except Exception:  # noqa: BLE001 - closing a dead socket is fine
                pass
        self._enabled.clear()

    def _spawn_if_needed(self) -> subprocess.Popen:
        """Start a Chrome process using the recorded launch options.

        Kept separate from ``launch`` so tests can stub out process creation.
        Uses the remembered options so an automatic reconnect restarts the
        same isolated profile instead of the user's daily browser.
        """
        options = self._launch_options
        headless = bool(options.get("headless"))
        url = options.get("url") or "about:blank"
        user_data_dir = options.get("user_data_dir")

        args = cdp.discover_launch_command(self.port) + [
            "--remote-debugging-port=%d" % self.port,
            "--remote-debugging-address=127.0.0.1",
            "--no-first-run",
            "--no-default-browser-check",
        ]
        if headless:
            args.append("--headless=new")
        if user_data_dir:
            args.append("--user-data-dir=" + os.path.abspath(user_data_dir))
        elif headless:
            args.append("--user-data-dir=" + tempfile.mkdtemp(prefix="chrome-mcp-"))
        args.append(url)

        log("launching: %s" % " ".join(args))
        self._launched = subprocess.Popen(
            args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        return self._launched

    def launch(
        self,
        headless: bool = False,
        url: str = "about:blank",
        user_data_dir: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Start Chrome with ``--remote-debugging-port`` and wait until ready."""
        self._launch_options = {
            "headless": headless,
            "url": url,
            "user_data_dir": user_data_dir,
        }
        try:
            info = cdp.version(self.port)
            return {
                "status": "already-running",
                "port": self.port,
                "browser": info.get("Browser"),
            }
        except cdp.ChromeNotDebugging:
            # Something else owns the port - starting Chrome will not help.
            raise
        except cdp.ChromeUnreachable:
            pass

        self._spawn_if_needed()

        deadline = time.time() + 30
        while time.time() < deadline:
            try:
                info = cdp.version(self.port)
                return {
                    "status": "launched",
                    "port": self.port,
                    "headless": headless,
                    "browser": info.get("Browser"),
                    "webSocketDebuggerUrl": info.get("webSocketDebuggerUrl"),
                }
            except CdpError:
                time.sleep(0.3)
        raise CdpError(
            "Chrome did not open a debugging port on 127.0.0.1:%d within 30s. "
            "A running Chrome silently ignores --remote-debugging-port, so an "
            "existing instance is the usual cause. Quit Chrome completely, or "
            "pass a fresh user_data_dir (for example "
            '"D:\\tmp\\chrome-mcp-profile") to start an isolated instance.'
            % self.port
        )

    def status(self) -> Dict[str, Any]:
        info = cdp.version(self.port)
        pages = [
            {"id": t.get("id"), "title": t.get("title"), "url": t.get("url")}
            for t in cdp.list_targets(self.port)
            if t.get("type") == "page"
        ]
        return {
            "port": self.port,
            "browser": info.get("Browser"),
            "pages": pages,
        }

    # -- target helpers ----------------------------------------------------
    def resolve(self, target_id: Optional[str]) -> Tuple[str, str]:
        """Return ``(target_id, session_id)``, defaulting to the first page."""
        client = self.client()
        if not target_id:
            pages = [t for t in cdp.list_targets(self.port) if t.get("type") == "page"]
            target_id = pages[0]["id"] if pages else client.create_page("about:blank")
        session_id = client.session(target_id)
        if target_id not in self._enabled:
            client.send("Page.enable", {}, session_id=session_id)
            client.send("Runtime.enable", {}, session_id=session_id)
            self._enabled.add(target_id)
        return target_id, session_id


BROWSER = Browser()


# --------------------------------------------------------------------------
# Utilities
# --------------------------------------------------------------------------
def _require_str(arguments: Dict[str, Any], key: str) -> str:
    value = arguments.get(key)
    if not isinstance(value, str):
        raise RpcError(-32602, "%r must be a string" % key)
    return value


_STATEMENT_HEAD = re.compile(
    r"^(?:const|let|var|if|for|while|do|switch|try|throw|function|class|return)\b"
)


def _script_body(expression: str) -> str:
    """Build the function body used to evaluate ``expression`` in the page.

    * Snippets that start with a statement keyword are run as a block, so
      ``const a = 1; return a;`` and ``if (x) { ... }`` work.
    * Everything else is treated as one expression and returned, so the value
      comes back JSON-serialised. A single trailing ``;`` is dropped because
      ``return (expr;)`` is a syntax error.
    """
    source = expression.strip()
    if not source:
        return "return undefined;"
    if _STATEMENT_HEAD.match(source):
        return source
    return "return (%s);" % source.rstrip(";").rstrip()


def _evaluate(
    session_id: str,
    expression: str,
    await_promise: bool = True,
    as_expression: bool = True,
) -> Any:
    """Run JavaScript in the page and return its value by value.

    ``as_expression=True`` is used by internal helpers that always pass a
    bare expression. ``page_evaluate`` passes ``False`` so the agent may send
    either an expression or a short statement block containing ``return``.
    """
    if as_expression:
        body = "return (%s);" % expression
    else:
        body = _script_body(expression)
    wrapped = "(function () {\n%s\n%s\n})()" % (_HELPERS_JS, body)
    result = BROWSER.client().send(
        "Runtime.evaluate",
        {
            "expression": wrapped,
            "returnByValue": True,
            "awaitPromise": await_promise,
            "userGesture": True,
        },
        session_id=session_id,
        timeout=60.0,
    )
    if result.get("exceptionDetails"):
        details = result["exceptionDetails"]
        message = (details.get("exception") or {}).get("description") or details.get("text")
        raise CdpError("JavaScript error: %s" % message)
    return (result.get("result") or {}).get("value")


def _wait_for_ready(session_id: str, timeout: float = 30.0) -> None:
    """Wait until ``document.readyState`` becomes ``complete`` (best effort)."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if _evaluate(session_id, "document.readyState", await_promise=False) == "complete":
                return
        except CdpError:
            return
        time.sleep(0.2)


def _wait_for_document(session_id: str, expected_url: str = "",
                      timeout: float = 20.0) -> bool:
    """Wait until the new tab has navigated away from the initial blank page.

    A target created with a URL first reports ``about:blank`` with
    ``readyState == "complete"``; an eager check therefore passes before the
    real navigation starts and reads empty values. Wait for the document to
    have a real URL and finish loading.
    """
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            state = _evaluate(
                session_id,
                "({href: location.href, ready: document.readyState})",
                await_promise=False,
            ) or {}
        except CdpError:
            state = {}
        href = state.get("href") or ""
        ready = state.get("ready") or ""
        navigated = bool(href) and not href.startswith("about:")
        if expected_url and expected_url.startswith("about:"):
            navigated = bool(href)
        if navigated and ready in ("interactive", "complete"):
            return True
        time.sleep(0.1)
    return False


def _selector_for(arguments: Dict[str, Any]) -> str:
    selector = arguments.get("selector")
    if not isinstance(selector, str) or not selector.strip():
        raise RpcError(-32602, "'selector' must be a non-empty CSS selector")
    return _js_str(selector.strip())


def _js_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _element_js(selector_json: str) -> str:
    """JS that resolves a selector to a visible/hidden element or throws."""
    return (
        "const el = document.querySelector(%s);\n"
        "if (!el) throw new Error('No element matches selector ' + %s);\n"
        % (selector_json, selector_json)
    )


def _dispatch_type(session_id: str, text: str) -> None:
    for char in text:
        BROWSER.client().send(
            "Input.dispatchKeyEvent",
            {"type": "char", "text": char, "unmodifiedText": char},
            session_id=session_id,
        )


def _click_point(session_id: str, selector: str, index: int = 0) -> Dict[str, Any]:
    expression = (
        "(() => {\n"
        "const nodes = Array.from(document.querySelectorAll(%s));\n"
        "const el = nodes[%d];\n"
        "if (!el) throw new Error('No element matches selector ' + %s);\n"
        "el.scrollIntoView({block: 'center', inline: 'center'});\n"
        "const rect = el.getBoundingClientRect();\n"
        "return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,\n"
        "        width: rect.width, height: rect.height,\n"
        "        visible: __visible(el), ref: __ref(el)};\n"
        "})()"
    ) % (_js_str(selector), index, _js_str(selector))
    box = _evaluate(session_id, expression, await_promise=False)
    if not box or not box.get("width"):
        raise CdpError("Element %r at index %d is not clickable (zero size)." % (selector, index))
    return box


def _press_mouse(session_id: str, x: float, y: float, button: str = "left", clicks: int = 1) -> None:
    client = BROWSER.client()
    for click in range(1, clicks + 1):
        client.send(
            "Input.dispatchMouseEvent",
            {"type": "mouseMoved", "x": x, "y": y, "button": "none"},
            session_id=session_id,
        )
        client.send(
            "Input.dispatchMouseEvent",
            {"type": "mousePressed", "x": x, "y": y, "button": button, "clickCount": click},
            session_id=session_id,
        )
        client.send(
            "Input.dispatchMouseEvent",
            {"type": "mouseReleased", "x": x, "y": y, "button": button, "clickCount": click},
            session_id=session_id,
        )


# --------------------------------------------------------------------------
# Tool handlers
# --------------------------------------------------------------------------
def chrome_status(arguments: Dict[str, Any]) -> Dict[str, Any]:
    """Report the connection state without raising on a cold start."""
    try:
        return {"connected": True, **BROWSER.status()}
    except cdp.ChromeUnreachable as error:
        return {
            "connected": False,
            "port": BROWSER.port,
            "state": "not-running",
            "message": str(error),
            "nextStep": "Call chrome_launch (pass user_data_dir to avoid clashing "
                        "with a running Chrome), then retry.",
        }
    except cdp.ChromeNotDebugging as error:
        return {
            "connected": False,
            "port": BROWSER.port,
            "state": "port-in-use",
            "message": str(error),
            "nextStep": "Free the port or start the server with CHROME_MCP_PORT "
                        "set to an unused port.",
        }


def chrome_launch(arguments: Dict[str, Any]) -> Dict[str, Any]:
    return BROWSER.launch(
        headless=bool(arguments.get("headless")),
        url=arguments.get("url") or "about:blank",
        user_data_dir=arguments.get("user_data_dir"),
    )


def browser_tabs(arguments: Dict[str, Any]) -> Dict[str, Any]:
    pages = []
    for target in cdp.list_targets(BROWSER.port):
        if target.get("type") != "page":
            continue
        pages.append(
            {
                "targetId": target.get("id"),
                "title": target.get("title"),
                "url": target.get("url"),
            }
        )
    return {"count": len(pages), "pages": pages}


def browser_open(arguments: Dict[str, Any]) -> Dict[str, Any]:
    url = arguments.get("url") or "about:blank"
    target_id = BROWSER.client().create_page(url)
    session_id = BROWSER.resolve(target_id)[1]

    # A freshly created target has no execution context yet; evaluating too
    # early silently yields empty values. Wait for a real document, then for
    # the load to finish.
    if not _wait_for_document(session_id, expected_url=url):
        raise CdpError(
            "The new tab did not finish loading %r. Retry, or check the URL." % url
        )
    return {
        "targetId": target_id,
        "title": _evaluate(session_id, "document.title", await_promise=False),
        "url": _evaluate(session_id, "location.href", await_promise=False) or url,
    }


def browser_close(arguments: Dict[str, Any]) -> Dict[str, Any]:
    target_id = _require_str(arguments, "target_id")
    cdp.close_page(target_id, BROWSER.port)
    return {"closed": target_id}


def browser_activate(arguments: Dict[str, Any]) -> Dict[str, Any]:
    target_id = _require_str(arguments, "target_id")
    cdp.activate_page(target_id, BROWSER.port)
    return {"activated": target_id}


def page_navigate(arguments: Dict[str, Any]) -> Dict[str, Any]:
    url = _require_str(arguments, "url")
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    result = BROWSER.client().send(
        "Page.navigate", {"url": url}, session_id=session_id, timeout=60.0
    )
    if result.get("errorText"):
        raise CdpError("Navigation to %s failed: %s" % (url, result["errorText"]))
    _wait_for_ready(session_id)
    return {
        "targetId": target_id,
        "url": _evaluate(session_id, "location.href", await_promise=False),
        "title": _evaluate(session_id, "document.title", await_promise=False),
    }


def page_back(arguments: Dict[str, Any]) -> Dict[str, Any]:
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    history = BROWSER.client().send("Page.getNavigationHistory", {}, session_id=session_id)
    index = int(history.get("currentIndex", 0))
    entries = history.get("entries") or []
    if index <= 0 or not entries:
        raise CdpError("No previous page in history for tab %r." % target_id)
    BROWSER.client().send(
        "Page.navigateToHistoryEntry",
        {"entryId": int(entries[index - 1]["id"])},
        session_id=session_id,
    )
    _wait_for_ready(session_id)
    return {
        "targetId": target_id,
        "url": _evaluate(session_id, "location.href", await_promise=False),
        "title": _evaluate(session_id, "document.title", await_promise=False),
    }


def page_snapshot(arguments: Dict[str, Any]) -> Any:
    """Return an accessibility-style tree of visible interactive/text nodes."""
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    expression = r"""
    (() => {
      const lines = [];
      const push = (depth, line) => lines.push('  '.repeat(depth) + line);
      const describe = (el) => {
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || '';
        const type = el.getAttribute('type') || '';
        const name = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 120);
        const href = tag === 'a' && el.getAttribute('href') ? ' -> ' + el.getAttribute('href') : '';
        const disabled = el.disabled ? ' (disabled)' : '';
        return tag + (role ? '[' + role + ']' : '') + (type ? '[' + type + ']' : '') + (name ? ' "' + name + '"' : '') + href + disabled + '  ref=' + __ref(el);
      };
      const interesting = new Set(['a','button','input','select','textarea','summary','label','h1','h2','h3','h4','h5','h6','img','li','tr','p','pre','code','table','form','dialog','nav','main','header','footer','article','section','aside']);
      let count = 0;
      const walk = (el, depth) => {
        if (count++ > 4000 || depth > 18) return;
        if (el.nodeType === 1 && !__visible(el)) return;
        if (el.nodeType === 3) {
          const text = el.textContent.trim().replace(/\s+/g, ' ');
          if (text) push(depth, '"' + text.slice(0, 160) + '"');
          return;
        }
        if (el.nodeType !== 1) return;
        const tag = el.tagName.toLowerCase();
        if (['script','style','noscript','svg','path','template'].includes(tag)) return;
        const isInteresting = interesting.has(tag) || el.getAttribute('role') || el.isContentEditable;
        const childDepth = isInteresting ? depth + 1 : depth;
        if (isInteresting) push(depth, describe(el));
        for (const child of el.childNodes) walk(child, childDepth);
      };
      walk(document.body || document.documentElement, 0);
      return {
        url: location.href,
        title: document.title,
        text: lines.join('\n'),
        scroll: {x: Math.round(scrollX), y: Math.round(scrollY),
                 height: document.documentElement.scrollHeight,
                 viewport: window.innerHeight}
      };
    })()
    """
    snapshot = _evaluate(session_id, expression, await_promise=False)
    snapshot["targetId"] = target_id
    return snapshot


def page_screenshot(arguments: Dict[str, Any]) -> Dict[str, Any]:
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    full_page = bool(arguments.get("full_page"))
    params: Dict[str, Any] = {"format": "png", "captureBeyondViewport": full_page}
    if full_page:
        metrics = BROWSER.client().send("Page.getLayoutMetrics", {}, session_id=session_id)
        size = metrics.get("contentSize") or metrics.get("cssContentSize") or {}
        width = min(int(size.get("width") or 1280), 16384)
        height = min(int(size.get("height") or 800), 16384)
        params["clip"] = {"x": 0, "y": 0, "width": width, "height": height, "scale": 1}
    result = BROWSER.client().send(
        "Page.captureScreenshot", params, session_id=session_id, timeout=60.0
    )
    data = result.get("data")
    if not data:
        raise CdpError("Chrome returned no screenshot data.")
    path = arguments.get("save_path")
    if not isinstance(path, str) or not path:
        path = os.path.join(
            tempfile.gettempdir(), "chrome-mcp-%d.png" % int(time.time() * 1000)
        )
    with open(path, "wb") as handle:
        handle.write(base64.b64decode(data))
    return {
        "savedTo": path,
        "sizeBytes": os.path.getsize(path),
        "fullPage": full_page,
        "note": "PNG written to disk; image bytes are not returned inline.",
    }


def page_evaluate(arguments: Dict[str, Any]) -> Dict[str, Any]:
    expression = _require_str(arguments, "expression")
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    value = _evaluate(
        session_id,
        expression,
        await_promise=bool(arguments.get("await_promise", True)),
        as_expression=False,
    )
    return {"targetId": target_id, "result": value}


def page_wait_for(arguments: Dict[str, Any]) -> Dict[str, Any]:
    """Poll until a JS expression is truthy or a selector matches."""
    selector = arguments.get("selector")
    expression = arguments.get("expression")
    if not selector and not expression:
        raise RpcError(-32602, "Provide either 'selector' or 'expression'")

    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    timeout = float(arguments.get("timeout_ms") or 15000) / 1000.0

    probe = (
        "(() => { const el = document.querySelector(%s); return !!(el && __visible(el)); })()"
        % _js_str(selector)
        if selector
        else expression
    )
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if _evaluate(session_id, probe, await_promise=False):
                return {"targetId": target_id, "matched": True, "waitedMs": int((timeout - (deadline - time.time())) * 1000)}
        except CdpError:
            pass
        time.sleep(0.15)
    raise CdpError(
        "Timed out after %dms waiting for %s"
        % (int(timeout * 1000), selector or expression)
    )


def page_click(arguments: Dict[str, Any]) -> Dict[str, Any]:
    selector = arguments.get("selector")
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    if selector:
        box = _click_point(session_id, selector, int(arguments.get("index") or 0))
        _press_mouse(session_id, box["x"], box["y"],
                     button=arguments.get("button") or "left",
                     clicks=int(arguments.get("click_count") or 1))
        return {"clicked": box["ref"], "at": {"x": round(box["x"], 1), "y": round(box["y"], 1)}}

    x, y = arguments.get("x"), arguments.get("y")
    if x is None or y is None:
        raise RpcError(-32602, "Provide 'selector' or both 'x' and 'y'")
    _press_mouse(session_id, float(x), float(y),
                 button=arguments.get("button") or "left",
                 clicks=int(arguments.get("click_count") or 1))
    return {"clickedAt": {"x": x, "y": y}}


def page_type(arguments: Dict[str, Any]) -> Dict[str, Any]:
    text = _require_str(arguments, "text")
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    selector = arguments.get("selector")
    if selector:
        box = _click_point(session_id, selector)
        _press_mouse(session_id, box["x"], box["y"])
        if arguments.get("clear"):
            BROWSER.client().send(
                "Runtime.evaluate",
                {"expression": "(document.activeElement || {}).select && document.activeElement.select()"},
                session_id=session_id,
            )
    _dispatch_type(session_id, text)
    if arguments.get("submit"):
        BROWSER.client().send(
            "Input.dispatchKeyEvent",
            {"type": "keyDown", "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13},
            session_id=session_id,
        )
        BROWSER.client().send(
            "Input.dispatchKeyEvent",
            {"type": "keyUp", "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13},
            session_id=session_id,
        )
        _wait_for_ready(session_id)
    return {"typed": len(text), "selector": selector, "submitted": bool(arguments.get("submit"))}


def page_hover(arguments: Dict[str, Any]) -> Dict[str, Any]:
    selector = _require_str(arguments, "selector")
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    box = _click_point(session_id, selector)
    BROWSER.client().send(
        "Input.dispatchMouseEvent",
        {"type": "mouseMoved", "x": box["x"], "y": box["y"], "button": "none"},
        session_id=session_id,
    )
    return {"hovered": box["ref"]}


def page_scroll(arguments: Dict[str, Any]) -> Dict[str, Any]:
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    client = BROWSER.client()
    delta_y = float(arguments.get("delta_y") or 800)
    delta_x = float(arguments.get("delta_x") or 0)
    selector = arguments.get("selector")

    if selector:
        # Scroll a scrollable container instead of the document.
        expression = (
            "(() => { const el = document.querySelector(%s);"
            " if (!el) throw new Error(\"No element matches selector \" + %s);"
            " el.scrollBy(%r, %r);"
            " return {x: Math.round(el.scrollLeft), y: Math.round(el.scrollTop),"
            " height: el.scrollHeight, viewport: el.clientHeight}; })()"
        ) % (_js_str(selector), _js_str(selector), delta_x, delta_y)
        return _evaluate(session_id, expression, await_promise=False)

    width = _evaluate(session_id, "innerWidth", await_promise=False) or 800
    height = _evaluate(session_id, "innerHeight", await_promise=False) or 600
    x = float(arguments.get("x") or (width / 2.0))
    y = float(arguments.get("y") or (height / 2.0))
    client.send(
        "Input.dispatchMouseEvent",
        {"type": "mouseMoved", "x": x, "y": y, "button": "none"},
        session_id=session_id,
    )
    client.send(
        "Input.dispatchMouseEvent",
        {
            "type": "mouseWheel",
            "x": x,
            "y": y,
            "deltaX": delta_x,
            "deltaY": delta_y,
        },
        session_id=session_id,
    )
    time.sleep(0.25)
    return _evaluate(
        session_id,
        "{y: Math.round(scrollY), x: Math.round(scrollX),"
        " height: document.documentElement.scrollHeight, viewport: innerHeight}",
        await_promise=False,
    )


def page_get_url(arguments: Dict[str, Any]) -> Dict[str, Any]:
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    return {
        "targetId": target_id,
        "url": _evaluate(session_id, "location.href", await_promise=False),
        "title": _evaluate(session_id, "document.title", await_promise=False),
    }


def page_get_text(arguments: Dict[str, Any]) -> Dict[str, Any]:
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    selector = arguments.get("selector")
    expression = (
        "(document.querySelector(%s) || {}).innerText || ''" % _js_str(selector)
        if selector
        else "(document.body ? document.body.innerText : '')"
    )
    text = _evaluate(session_id, expression, await_promise=False) or ""
    limit = int(arguments.get("max_chars") or 20000)
    return {
        "selector": selector,
        "truncated": len(text) > limit,
        "text": text[:limit],
    }


def page_set_viewport(arguments: Dict[str, Any]) -> Dict[str, Any]:
    _, session_id = BROWSER.resolve(arguments.get("target_id"))
    width = int(arguments.get("width") or 1280)
    height = int(arguments.get("height") or 800)
    BROWSER.client().send(
        "Emulation.setDeviceMetricsOverride",
        {"width": width, "height": height, "deviceScaleFactor": 1, "mobile": False},
        session_id=session_id,
    )
    return {"width": width, "height": height}

def page_console(arguments: Dict[str, Any]) -> Any:
    """Return console messages and uncaught exceptions collected so far."""
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    limit = int(arguments.get("max_messages") or 200)
    expression = r"""
    (() => {
      const entries = (window.__chromeMcpConsole || []).slice(-LIMIT).map((e) => ({
        type: e.type, text: e.text, ts: e.ts
      }));
      return {url: location.href, count: entries.length, messages: entries};
    })()
    """.replace("LIMIT", str(limit))
    return _evaluate(session_id, expression, await_promise=False)


def page_inject_console_hook(arguments: Dict[str, Any]) -> Dict[str, Any]:
    """Install a console/error recorder so page_console can report messages.

    ``Page.addScriptToEvaluateOnNewDocument`` keeps the recorder across
    navigations. Call once per page before inspecting console output.
    """
    target_id, session_id = BROWSER.resolve(arguments.get("target_id"))
    hook = r"""
    (function () {
      if (window.__chromeMcpConsole) return;
      const entries = [];
      window.__chromeMcpConsole = entries;
      const record = (type) => (event) => {
        entries.push({type: type, text: event.message || String(event), ts: Date.now()});
        if (entries.length > 1000) entries.shift();
      };
      window.addEventListener('error', record('error'));
      window.addEventListener('unhandledrejection', record('unhandledrejection'));
      ['log', 'info', 'warn', 'error', 'debug'].forEach((level) => {
        const original = console[level].bind(console);
        console[level] = (...args) => {
          entries.push({
            type: level,
            text: args.map((a) => {
              try { return typeof a === 'string' ? a : JSON.stringify(a); }
              catch (err) { return String(a); }
            }).join(' '),
            ts: Date.now()
          });
          original(...args);
        };
      });
    })();
    """
    BROWSER.client().send(
        "Page.addScriptToEvaluateOnNewDocument", {"source": hook}, session_id=session_id
    )
    BROWSER.client().send(
        "Runtime.evaluate", {"expression": hook, "returnByValue": True}, session_id=session_id
    )
    if not _evaluate(session_id, "Array.isArray(window.__chromeMcpConsole)", await_promise=False):
        raise CdpError("Console recorder did not install in the page.")
    return {"targetId": target_id, "hooked": True}
