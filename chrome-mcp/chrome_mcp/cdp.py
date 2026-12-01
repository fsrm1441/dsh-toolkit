"""Chrome DevTools Protocol client.

Two pieces make up the transport:

* ``_WS_BRIDGE`` - a tiny Node.js helper that owns the browser WebSocket
  (Node >= 22 ships a global ``WebSocket``). Python 3.8 has no WebSocket client
  in the standard library, and this keeps the server dependency-free.
* ``CDPClient`` - sends CDP commands, tracks responses by id, and exposes
  events such as ``Target.attachedToTarget`` through a callback.

Every CDP call is also mirrored as a ``chrome-devtools`` issue in the error
message so the agent can act on it.
"""

from __future__ import annotations

import errno
import itertools
import json
import os
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import urlparse

from .protocol import log

DEFAULT_PORT = 9222


class CdpError(Exception):
    """Raised when Chrome is unreachable or a command fails."""


_WS_BRIDGE = r"""
// Minimal WebSocket <-> stdio JSON bridge for Chrome DevTools Protocol.
// argv[2] = ws url.  stdin lines: {"id":n,"method":m,"params":p}.
// stdout lines: {"id":n,"result":r} | {"id":n,"error":e} | {"event":name,"params":p}
"use strict";
// With `node -e <script> <url>` the url is the last argument; accept both
// layouts so the bridge never silently receives undefined.
const url = process.argv[process.argv.length - 1];
if (!url || !/^wss?:\/\//.test(url)) {
  console.log(JSON.stringify({ event: "$bridge", params: { state: "error", error: "invalid ws url: " + url } }));
  process.exit(1);
}
let ws;
try {
  ws = new WebSocket(url);
} catch (err) {
  console.log(JSON.stringify({ event: "$bridge", params: { state: "error", error: String(err && err.message || err) } }));
  process.exit(1);
}
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

ws.addEventListener("open", () => {
  send({ event: "$bridge", params: { state: "open" } });
});
ws.addEventListener("message", (event) => {
  let msg;
  try {
    msg = JSON.parse(typeof event.data === "string" ? event.data : "");
  } catch (err) {
    return;
  }
  if (msg.id !== undefined && msg.id !== null) {
    send(msg.error ? { id: msg.id, error: msg.error } : { id: msg.id, result: msg.result });
  } else if (msg.method) {
    send({ event: msg.method, params: msg.params || {} });
  }
});
ws.addEventListener("error", () => {
  send({ event: "$bridge", params: { state: "error" } });
  process.exit(1);
});
ws.addEventListener("close", () => {
  send({ event: "$bridge", params: { state: "closed" } });
  process.exit(0);
});

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    try {
      if (ws.readyState === 1) ws.send(line);
    } catch (err) {
      send({ event: "$bridge", params: { state: "send-error", error: String(err) } });
    }
  }
});
process.stdin.on("end", () => process.exit(0));
"""


# --------------------------------------------------------------------------
# HTTP helpers
# --------------------------------------------------------------------------
class ChromeUnreachable(CdpError):
    """Nothing is listening on the debugging port."""


class ChromeNotDebugging(CdpError):
    """Something answered on the port, but it is not a DevTools endpoint."""


# Closed loopback ports can take seconds to refuse on machines with a local
# security agent, so the probe timeout must be generous; a healthy DevTools
# endpoint replies in milliseconds.
PROBE_TIMEOUT = float(os.environ.get("CHROME_MCP_PROBE_TIMEOUT") or 6.0)
CONNECT_TIMEOUT = float(os.environ.get("CHROME_MCP_CONNECT_TIMEOUT") or 3.0)


def _port_is_open(port: int, host: str = "127.0.0.1", timeout: float = CONNECT_TIMEOUT) -> bool:
    """Return True when a TCP connection to ``host:port`` succeeds."""
    socket_ = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    socket_.settimeout(timeout)
    try:
        socket_.connect((host, port))
        return True
    except OSError:
        return False
    finally:
        socket_.close()


def _http_json(
    url: str,
    timeout: float = PROBE_TIMEOUT,
    method: str = "GET",
) -> Any:
    """GET/PUT ``url`` and decode JSON, classifying failures precisely.

    Raises ``ChromeUnreachable`` when nothing listens, and
    ``ChromeNotDebugging`` when the port is taken by another program, so callers
    can tell "Chrome is not running" apart from "something else owns 9222".
    """
    parsed = urlparse(url)
    port = parsed.port or DEFAULT_PORT
    request = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        raise ChromeNotDebugging(
            "Port %d answered with HTTP %d, but it is not a Chrome DevTools "
            "endpoint. Another program is using the port; free it or set "
            "CHROME_MCP_PORT to an unused port." % (port, error.code)
        )
    except urllib.error.URLError as error:
        # URLError wraps the socket error; on Windows a refused loopback
        # connection arrives as ConnectionRefusedError(10061).
        reason = getattr(error, "reason", error)
        refused = (
            isinstance(reason, ConnectionRefusedError)
            or getattr(reason, "errno", None) in (10061, errno.ECONNREFUSED)
            or getattr(reason, "winerror", None) == 10061
        )
        if refused:
            raise ChromeUnreachable(
                "Nothing is listening on 127.0.0.1:%d, so Chrome is not running "
                "with --remote-debugging-port. Call chrome_launch, or start Chrome "
                "manually with that flag." % port
            )
        if _port_is_open(port):
            raise ChromeNotDebugging(
                "Port %d is open but did not answer the DevTools HTTP API (%s). "
                "Another program may own the port; free it or set CHROME_MCP_PORT."
                % (port, reason)
            )
        raise ChromeUnreachable(
            "No DevTools endpoint on 127.0.0.1:%d (%s). A firewall or security "
            "agent may be blocking loopback connections." % (port, reason)
        )
    except OSError as error:
        # A service that accepts TCP then drops the connection (SMB, RDP, a
        # local proxy or firewall) arrives here instead of as URLError.
        if _port_is_open(port):
            raise ChromeNotDebugging(
                "Port %d accepts connections but is not speaking the DevTools "
                "protocol (%s: %s). Another program owns the port; free it or "
                "set CHROME_MCP_PORT to an unused port."
                % (port, error.__class__.__name__, error)
            )
        raise ChromeUnreachable(
            "No DevTools endpoint on 127.0.0.1:%d (%s: %s)."
            % (port, error.__class__.__name__, error)
        )
    text = body.strip()
    if not text:
        return {}
    try:
        return json.loads(text)
    except ValueError:
        # /json/close and /json/activate answer with plain text such as
        # "Target is closing"; anything that is not JSON but came from a
        # DevTools endpoint is returned as {"text": ...}.
        if method != "GET" or _looks_like_devtools(port):
            return {"text": text}
        raise ChromeNotDebugging(
            "Port %d returned non-JSON data; it is not a Chrome DevTools "
            "endpoint." % port
        )


def _looks_like_devtools(port: int) -> bool:
    """True when /json/version on ``port`` parses as a DevTools response."""
    try:
        with urllib.request.urlopen(
            "http://127.0.0.1:%d/json/version" % port, timeout=2.0
        ) as response:
            payload = json.loads(response.read().decode("utf-8", "replace"))
    except Exception:  # noqa: BLE001 - any failure means "not DevTools"
        return False
    return isinstance(payload, dict) and "webSocketDebuggerUrl" in payload


def version(port: int = DEFAULT_PORT) -> Dict[str, Any]:
    """Return ``/json/version`` for the browser on ``port``."""
    return _http_json("http://127.0.0.1:%d/json/version" % port)


def list_targets(port: int = DEFAULT_PORT) -> List[Dict[str, Any]]:
    """Return ``/json/list`` - open pages, workers, and iframes."""
    targets = _http_json("http://127.0.0.1:%d/json/list" % port)
    return targets if isinstance(targets, list) else []


def find_page(target_id: str, port: int = DEFAULT_PORT) -> Dict[str, Any]:
    for target in list_targets(port):
        if target.get("id") == target_id:
            return target
    raise CdpError("No open page with target id %r. Call browser_tabs to list pages." % target_id)


def new_page(url: str = "about:blank", port: int = DEFAULT_PORT) -> Dict[str, Any]:
    prefix = "http://127.0.0.1:%d" % port
    quoted = urllib.parse.quote(url, safe="")
    return _http_json(prefix + "/json/new?" + quoted, method="PUT", timeout=10.0)


def close_page(target_id: str, port: int = DEFAULT_PORT) -> None:
    """Close a tab. Chrome answers with the plain text "Target is closing"."""
    _http_json("http://127.0.0.1:%d/json/close/%s" % (port, target_id), method="PUT")


def activate_page(target_id: str, port: int = DEFAULT_PORT) -> None:
    """Focus a tab. Chrome answers with the plain text "Target activated"."""
    _http_json("http://127.0.0.1:%d/json/activate/%s" % (port, target_id), method="PUT")


# --------------------------------------------------------------------------
# WebSocket client
# --------------------------------------------------------------------------
class _Socket:
    """One WebSocket, owned by a Node.js child process."""

    def __init__(self, ws_url: str) -> None:
        node = _find_node()
        if node is None:
            raise CdpError(
                "Node.js >= 22 is required for the DevTools WebSocket bridge. "
                "Install Node or point CHROME_MCP_NODE at a node executable."
            )
        self._process = subprocess.Popen(
            [node, "-e", _WS_BRIDGE, ws_url],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            bufsize=1,
            universal_newlines=True,
            encoding="utf-8",
        )
        self._next_id = itertools.count(1)
        self._pending: Dict[int, Dict[str, Any]] = {}
        self._lock = threading.Lock()
        self._write_lock = threading.Lock()
        self._closed = False
        self.link_ready = threading.Event()
        self.bridge_error: Optional[str] = None
        self.on_event: Optional[Callable[[str, Dict[str, Any]], None]] = None

        self._reader = threading.Thread(target=self._read_loop, name="cdp-reader", daemon=True)
        self._reader.start()

    # -- public ------------------------------------------------------------
    def send(
        self,
        method: str,
        params: Optional[Dict[str, Any]] = None,
        timeout: float = 30.0,
        session_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        if self._closed:
            raise CdpError("DevTools connection is closed.")
        with self._lock:
            command_id = next(self._next_id)
            entry: Dict[str, Any] = {"event": threading.Event(), "result": None, "error": None}
            self._pending[command_id] = entry

        message: Dict[str, Any] = {"id": command_id, "method": method, "params": params or {}}
        if session_id:
            message["sessionId"] = session_id
        self._write(message)

        if not entry["event"].wait(timeout):
            with self._lock:
                self._pending.pop(command_id, None)
            raise CdpError("Timed out after %ss while calling %s." % (timeout, method))
        if entry["error"]:
            error = entry["error"] or {}
            raise CdpError(
                "%s failed: %s" % (method, error.get("message") or error)
            )
        return entry["result"] or {}

    @property
    def closed(self) -> bool:
        """True once the bridge reported close/error or the pipe broke."""
        return self._closed or self._process.poll() is not None

    def close(self) -> None:
        self._closed = True
        try:
            if self._process.stdin:
                self._process.stdin.close()
        except Exception:  # noqa: BLE001
            pass
        try:
            self._process.terminate()
        except Exception:  # noqa: BLE001
            pass

    # -- internals ---------------------------------------------------------
    def _write(self, message: Dict[str, Any]) -> None:
        payload = json.dumps(message) + "\n"
        with self._write_lock:
            try:
                self._process.stdin.write(payload)
                self._process.stdin.flush()
            except (BrokenPipeError, ValueError, OSError) as error:
                raise CdpError("DevTools connection closed while sending %s: %s" % (message.get("method"), error))

    def _read_loop(self) -> None:
        stream = self._process.stdout
        if stream is None:
            return
        for raw in stream:
            line = raw.strip()
            if not line:
                continue
            try:
                message = json.loads(line)
            except ValueError:
                continue

            if "event" in message:
                if message["event"] == "$bridge":
                    bridge = message.get("params") or {}
                    state = bridge.get("state")
                    if state == "open":
                        self.link_ready.set()
                    elif state in ("closed", "error"):
                        self._closed = True
                        if bridge.get("error"):
                            self.bridge_error = str(bridge["error"])
                        self.link_ready.set()
                elif self.on_event:
                    self.on_event(message["event"], message.get("params") or {})
                continue

            command_id = message.get("id")
            with self._lock:
                entry = self._pending.pop(command_id, None)
            if entry is None:
                continue
            if "error" in message:
                entry["error"] = message["error"]
            else:
                entry["result"] = message.get("result")
            entry["event"].set()


class CDPClient:
    """A browser-level DevTools session with per-page session multiplexing."""

    def __init__(self, port: int = DEFAULT_PORT, ws_url: Optional[str] = None) -> None:
        self.port = port
        if ws_url is None:
            info = version(port)
            ws_url = info.get("webSocketDebuggerUrl")
            if not ws_url:
                raise CdpError(
                    "Chrome at 127.0.0.1:%d did not report a webSocketDebuggerUrl. "
                    "A browser WebSocket endpoint is required." % port
                )
        self._socket = _Socket(ws_url)
        self._session_lock = threading.Lock()
        self._session_events: Dict[str, threading.Event] = {}
        self._socket.on_event = self._dispatch

        opened = self._socket.link_ready.wait(10.0)
        if not opened or self._socket._closed:
            reason = getattr(self._socket, "bridge_error", None)
            self._socket.close()
            raise CdpError(
                "Could not open a WebSocket to %s%s"
                % (ws_url, (": " + reason) if reason else " (timed out)")
            )

    # -- sessions ----------------------------------------------------------
    def attach(self, target_id: str) -> str:
        """Attach to a page target and return its session id."""
        event = threading.Event()
        holder: Dict[str, str] = {}
        with self._session_lock:
            self._session_events[target_id] = event
            self._pending_attach = getattr(self, "_pending_attach", {})
            self._pending_attach[target_id] = holder

        result = self._socket.send(
            "Target.attachToTarget", {"targetId": target_id, "flatten": True}, timeout=15.0
        )
        session_id = result.get("sessionId")
        if session_id:
            holder["sessionId"] = session_id
            event.set()
        if not event.wait(10.0) or not holder.get("sessionId"):
            raise CdpError("Could not attach to page %r." % target_id)
        return holder["sessionId"]

    def session(self, target_id: str) -> str:
        with self._session_lock:
            pending = getattr(self, "_pending_attach", {})
            holder = pending.get(target_id)
            if holder and holder.get("sessionId"):
                return holder["sessionId"]
        return self.attach(target_id)

    def create_page(self, url: str = "about:blank") -> str:
        """Open a new tab through the browser session and return its target id."""
        result = self._socket.send("Target.createTarget", {"url": url}, timeout=30.0)
        target_id = result.get("targetId")
        if not target_id:
            raise CdpError("Chrome did not return a target id for the new tab.")
        return target_id

    def detach(self, session_id: str) -> None:
        try:
            self._socket.send("Target.detachFromTarget", {"sessionId": session_id}, timeout=5.0)
        except CdpError:
            pass

    # -- commands ----------------------------------------------------------
    def send(
        self,
        method: str,
        params: Optional[Dict[str, Any]] = None,
        session_id: Optional[str] = None,
        timeout: float = 30.0,
    ) -> Dict[str, Any]:
        return self._socket.send(method, params, timeout=timeout, session_id=session_id)

    @property
    def is_closed(self) -> bool:
        """True when the underlying DevTools WebSocket is gone."""
        return self._socket.closed

    def close(self) -> None:
        self._socket.close()

    # -- events ------------------------------------------------------------
    _EVENTS_OF_INTEREST = (
        "Page.loadEventFired",
        "Page.javascriptDialogOpening",
        "Page.frameNavigated",
        "Runtime.consoleAPICalled",
        "Runtime.exceptionThrown",
        "Inspector.targetCrashed",
    )

    def _dispatch(self, event: str, params: Dict[str, Any]) -> None:
        if event in self._EVENTS_OF_INTEREST:
            log("event: %s" % event)


def _find_node() -> Optional[str]:
    candidates = [os.environ.get("CHROME_MCP_NODE"), "node", "node.exe"]
    for candidate in candidates:
        if not candidate:
            continue
        path = shutil.which(candidate) if os.path.sep not in candidate else candidate
        if path and os.path.exists(path):
            return path
    return None


def discover_launch_command(port: int = DEFAULT_PORT) -> List[str]:
    """Build a Chrome launch command with remote debugging enabled."""
    explicit = os.environ.get("CHROME_MCP_CHROME")
    candidates = [
        explicit,
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ]
    for candidate in candidates:
        if candidate and os.path.exists(candidate):
            return [candidate]
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chrome"):
        found = shutil.which(name)
        if found:
            return [found]
    raise CdpError(
        "Could not find Chrome. Set CHROME_MCP_CHROME to the chrome executable path."
    )


