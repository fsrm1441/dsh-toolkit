"""Tool schemas and registration for the Chrome DevTools MCP server."""

from __future__ import annotations

from typing import Any, Callable, Dict, List, Tuple

from . import browser as B

TARGET_ID = {
    "type": "string",
    "description": "Page target id from browser_tabs. Omit to use the first open page.",
}

Tool = Tuple[str, str, Dict[str, Any], Callable[[Dict[str, Any]], Any]]

TOOLS: List[Tool] = [
    # -- connection -------------------------------------------------------
    (
        "chrome_status",
        "Check the DevTools connection and list open pages. Call this first.",
        {"type": "object", "properties": {}, "additionalProperties": False},
        B.chrome_status,
    ),
    (
        "chrome_launch",
        "Start Google Chrome with --remote-debugging-port on 127.0.0.1:9222 and wait "
        "until it is ready. Does nothing if Chrome is already listening. Use "
        "headless=true for CI. If Chrome is already running without debugging, "
        "close it first or pass a fresh user_data_dir.",
        {
            "type": "object",
            "properties": {
                "headless": {"type": "boolean", "description": "Run without a visible window.", "default": False},
                "url": {"type": "string", "description": "Initial URL to open.", "default": "about:blank"},
                "user_data_dir": {
                    "type": "string",
                    "description": "Isolated profile directory. Recommended to avoid clashing with a running Chrome.",
                },
            },
            "additionalProperties": False,
        },
        B.chrome_launch,
    ),
    # -- tabs -------------------------------------------------------------
    (
        "browser_tabs",
        "List open pages (tabs) with their target ids, titles, and URLs.",
        {"type": "object", "properties": {}, "additionalProperties": False},
        B.browser_tabs,
    ),
    (
        "browser_open",
        "Open a new tab, wait for it to load, and return its target id.",
        {
            "type": "object",
            "properties": {"url": {"type": "string", "description": "URL to open."}},
            "required": ["url"],
            "additionalProperties": False,
        },
        B.browser_open,
    ),
    (
        "browser_close",
        "Close a tab by target id.",
        {
            "type": "object",
            "properties": {"target_id": TARGET_ID},
            "required": ["target_id"],
            "additionalProperties": False,
        },
        B.browser_close,
    ),
    (
        "browser_activate",
        "Focus a tab (bring it to the front).",
        {
            "type": "object",
            "properties": {"target_id": TARGET_ID},
            "required": ["target_id"],
            "additionalProperties": False,
        },
        B.browser_activate,
    ),
    # -- navigation -------------------------------------------------------
    (
        "page_navigate",
        "Navigate a page to a URL and wait for load. Returns the final URL and title.",
        {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "Absolute URL."},
                "target_id": TARGET_ID,
            },
            "required": ["url"],
            "additionalProperties": False,
        },
        B.page_navigate,
    ),
    (
        "page_back",
        "Go to the previous entry in the page's history.",
        {
            "type": "object",
            "properties": {"target_id": TARGET_ID},
            "additionalProperties": False,
        },
        B.page_back,
    ),
    (
        "page_wait_for",
        "Wait until a CSS selector matches a visible element or a JS expression is truthy.",
        {
            "type": "object",
            "properties": {
                "selector": {"type": "string", "description": "CSS selector to wait for."},
                "expression": {"type": "string", "description": "JS expression that must become truthy."},
                "timeout_ms": {"type": "integer", "description": "Maximum wait in ms.", "default": 15000},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_wait_for,
    ),
    # -- reading ----------------------------------------------------------
    (
        "page_snapshot",
        "Return an indented accessibility-style tree of the visible page: headings, "
        "links, buttons, inputs, and text, each with a `ref=` CSS selector. Use the "
        "selectors from here with page_click / page_type.",
        {
            "type": "object",
            "properties": {"target_id": TARGET_ID},
            "additionalProperties": False,
        },
        B.page_snapshot,
    ),
    (
        "page_get_text",
        "Return the visible text of the page or of one element.",
        {
            "type": "object",
            "properties": {
                "selector": {"type": "string", "description": "Optional CSS selector."},
                "max_chars": {"type": "integer", "description": "Truncate the result.", "default": 20000},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_get_text,
    ),
    (
        "page_get_url",
        "Return the current URL and title of a page.",
        {
            "type": "object",
            "properties": {"target_id": TARGET_ID},
            "additionalProperties": False,
        },
        B.page_get_url,
    ),
    (
        "page_screenshot",
        "Capture a PNG screenshot of the viewport or the full page and save it to disk.",
        {
            "type": "object",
            "properties": {
                "full_page": {"type": "boolean", "description": "Capture beyond the viewport.", "default": False},
                "save_path": {"type": "string", "description": "Where to write the PNG. Defaults to a temp file."},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_screenshot,
    ),
    (
        "page_console",
        "Return console messages and uncaught errors recorded by page_inject_console_hook.",
        {
            "type": "object",
            "properties": {
                "max_messages": {"type": "integer", "default": 200},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_console,
    ),
    (
        "page_inject_console_hook",
        "Install a console/error recorder in the page (and future documents) for page_console.",
        {
            "type": "object",
            "properties": {"target_id": TARGET_ID},
            "additionalProperties": False,
        },
        B.page_inject_console_hook,
    ),
    # -- interaction ------------------------------------------------------
    (
        "page_click",
        "Click an element by CSS selector, or click viewport coordinates. "
        "Uses real mouse events so handlers that need a trusted click work.",
        {
            "type": "object",
            "properties": {
                "selector": {"type": "string", "description": "CSS selector of the element to click."},
                "index": {"type": "integer", "description": "Which match to click (0-based).", "default": 0},
                "x": {"type": "number", "description": "Viewport X when no selector is given."},
                "y": {"type": "number", "description": "Viewport Y when no selector is given."},
                "button": {"type": "string", "enum": ["left", "right", "middle"], "default": "left"},
                "click_count": {"type": "integer", "default": 1},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_click,
    ),
    (
        "page_type",
        "Type text into the focused element or into an element matched by a selector. "
        "Set submit=true to press Enter afterwards.",
        {
            "type": "object",
            "properties": {
                "text": {"type": "string", "description": "Text to type."},
                "selector": {"type": "string", "description": "Optional element to focus first."},
                "clear": {"type": "boolean", "description": "Select existing text first.", "default": False},
                "submit": {"type": "boolean", "description": "Press Enter after typing.", "default": False},
                "target_id": TARGET_ID,
            },
            "required": ["text"],
            "additionalProperties": False,
        },
        B.page_type,
    ),
    (
        "page_hover",
        "Move the mouse over an element matched by a CSS selector.",
        {
            "type": "object",
            "properties": {
                "selector": {"type": "string"},
                "target_id": TARGET_ID,
            },
            "required": ["selector"],
            "additionalProperties": False,
        },
        B.page_hover,
    ),
    (
        "page_scroll",
        "Scroll the page with a mouse wheel event and report the new position.",
        {
            "type": "object",
            "properties": {
                "delta_y": {"type": "integer", "description": "Pixels to scroll (positive = down).", "default": 800},
                "x": {"type": "number", "description": "Wheel X coordinate.", "default": 10},
                "y": {"type": "number", "description": "Wheel Y coordinate.", "default": 10},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_scroll,
    ),
    (
        "page_set_viewport",
        "Resize the page viewport with device metrics emulation.",
        {
            "type": "object",
            "properties": {
                "width": {"type": "integer", "default": 1280},
                "height": {"type": "integer", "default": 800},
                "target_id": TARGET_ID,
            },
            "additionalProperties": False,
        },
        B.page_set_viewport,
    ),
    (
        "page_evaluate",
        "Evaluate a JavaScript expression in the page and return its JSON value. "
        "Prefer page_snapshot and page_get_text for reading, and the dedicated tools "
        "for clicking and typing.",
        {
            "type": "object",
            "properties": {
                "expression": {"type": "string", "description": "JavaScript expression."},
                "await_promise": {"type": "boolean", "description": "Await a returned promise.", "default": True},
                "target_id": TARGET_ID,
            },
            "required": ["expression"],
            "additionalProperties": False,
        },
        B.page_evaluate,
    ),
]


def register(server) -> None:
    for name, description, schema, handler in TOOLS:
        server.tool(name, description, schema, handler)
