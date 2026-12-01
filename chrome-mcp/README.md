# Chrome MCP - let an AI agent drive Google Chrome

An **MCP stdio server** that gives any MCP client (DSH, Claude Desktop, Cursor,
Cline, ...) 21 tools to open Google Chrome, read pages, click, type, scroll, run
JavaScript, and take screenshots - all through the
[Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/).

No browser extension is required: Chrome exposes CDP when it is started with
`--remote-debugging-port`, and this server talks to it over WebSocket.

## Features

- **Self-healing connection.** If Chrome is restarted or crashes, the next tool
  call detects the dead WebSocket, reconnects, and relaunches Chrome with the
  same `user_data_dir` you originally passed.
- **Zero Python dependencies.** JSON-RPC is implemented directly; the WebSocket
  is a ~50-line Node helper using the built-in `WebSocket` (Node >= 22).
- **Launch or attach.** Start Chrome yourself, or call `chrome_launch`
  (visible or `--headless=new`).
- **Agent-friendly reading.** `page_snapshot` returns an indented tree of
  headings, links, buttons, and inputs - each with a CSS `ref=` selector - so the
  model can act without guessing selectors.
- **Real input events.** `page_click` / `page_type` / `page_hover` /
  `page_scroll` use `Input.dispatch*`, so trusted-event handlers work.
- **Bounded output.** Long text is truncated and screenshots are written to disk
  instead of flooding the context window.
- **Clear errors.** Every failure comes back as an `isError` tool result with an
  actionable message (for example how to start Chrome with debugging enabled).

## Tools

| Tool | Purpose |
| --- | --- |
| `chrome_status` | Check the connection and list open pages. Call this first. |
| `chrome_launch` | Start Chrome with `--remote-debugging-port` (optional headless profile). |
| `browser_tabs` | List pages with their `targetId`, title, and URL. |
| `browser_open` | Open a new tab and wait for it to load. |
| `browser_close` / `browser_activate` | Close or focus a tab. |
| `page_navigate` | Navigate and wait for load. |
| `page_back` | Go to the previous history entry. |
| `page_wait_for` | Wait for a visible selector or a truthy JS expression. |
| `page_snapshot` | Accessibility-style tree of the visible page with `ref=` selectors. |
| `page_get_text` | Visible text of the page or of one element. |
| `page_get_url` | Current URL and title. |
| `page_screenshot` | PNG of the viewport or full page, saved to disk. |
| `page_console` | Console messages/errors recorded by `page_inject_console_hook`. |
| `page_inject_console_hook` | Install the console recorder (persists across navigations). |
| `page_click` | Click by CSS selector or viewport coordinates. |
| `page_type` | Type into the focused element or a selector; optional Enter. |
| `page_hover` | Move the mouse over a selector. |
| `page_scroll` | Wheel scroll the page or a scrollable container. |
| `page_set_viewport` | Emulate a viewport size. |
| `page_evaluate` | Run an expression or a short statement block in the page. |

## Requirements

- Python >= 3.8. On this machine use the user's default venv:
  `<PYTHON>` (Python 3.11.13).
  Do not rely on `python` from `PATH`.
- Node.js >= 22 on `PATH` (WebSocket bridge only)
- Google Chrome or Chrome-compatible Edge/Chromium

`CHROME_MCP_NODE` overrides the node executable, `CHROME_MCP_CHROME` overrides
the Chrome path, and `CHROME_MCP_PORT` changes the default debug port (9222).

## Quick start

```powershell
cd chrome-mcp
$py = "<PYTHON>"

& $py -B server.py --list-tools      # 21 tool names
& $py -B server.py                   # speak MCP on stdin/stdout
& $py -B -m unittest discover -s tests
```

### Start Chrome with a debugging port

Easiest - let the server do it:

```text
chrome_launch { "headless": false, "user_data_dir": "D:\\tmp\\chrome-mcp-profile" }
```

Or start Chrome yourself (a fresh profile avoids clashing with a running
browser, which silently ignores new flags):

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" `
    --remote-debugging-port=9222 `
    --user-data-dir="D:\tmp\chrome-mcp-profile"
```

Then verify: <http://127.0.0.1:9222/json/version>.

### Register with DSH

Add a stdio entry (Settings -> MCP -> Add server):

```text
Name:       chrome
Transport:  stdio
Command:    <PYTHON>
Arguments:  <WORKSPACE>\chrome-mcp\server.py
```

Tools then appear to the agent as `mcp__chrome__page_snapshot` and so on.

### Register with Claude Desktop

```json
{
  "mcpServers": {
    "chrome": {
      "command": "<PYTHON>",
      "args": ["<WORKSPACE>\\chrome-mcp\\server.py"]
    }
  }
}
```

## Example session

```text
chrome_status                                -> connected, 1 page
page_navigate   { "url": "https://example.com" }
page_snapshot                                -> h1 "Example Domain" ref=h1 ...
page_screenshot { "full_page": true, "save_path": "D:\\tmp\\shot.png" }
page_evaluate   { "expression": "document.title" }
page_click      { "selector": "a" }
```

## Layout

```text
chrome-mcp/
├── chrome_mcp/
│   ├── protocol.py   # MCP stdio / JSON-RPC 2.0 transport
│   ├── cdp.py        # DevTools client + Node WebSocket bridge
│   ├── browser.py    # connection management and tool handlers
│   ├── tools.py      # tool schemas
│   └── __main__.py   # CLI entry point
├── tests/
├── examples/
└── server.py         # $py -B server.py
```

## Using your normal browser vs. an isolated profile

Chrome **cannot** attach a debugging port to an instance that is already
running: an existing process silently ignores `--remote-debugging-port`.
Two workable patterns:

1. **Isolated profile (recommended).** Start a separate window that does not
   touch your daily browser:

   ```text
   chrome_launch { "user_data_dir": "D:\\tmp\\chrome-mcp-profile" }
   ```

   Keep using that window for automation; your normal Chrome stays untouched.

2. **Quit first.** Fully exit every Chrome window, then run `chrome_launch`
   (or start Chrome yourself with `--remote-debugging-port=9222`).

## Troubleshooting

`chrome_status` returns a `state` instead of raising, so a cold start is easy to
diagnose:

| `state` | Meaning | Fix |
| --- | --- | --- |
| `connected` | Chrome is listening and answering. | Use the tools. |
| `not-running` | Nothing listens on the debug port. | Call `chrome_launch`. |
| `port-in-use` | The port is taken by a non-DevTools program. | Free the port or set `CHROME_MCP_PORT`. |

Loopback probes can be slow on machines with a local security agent: closing
TCP to an unused port may take ~2 s before the refusal arrives. `chrome_status`
therefore returns in about 2 s when Chrome is down. Tune with
`CHROME_MCP_PROBE_TIMEOUT` (HTTP read, default 6 s) and
`CHROME_MCP_CONNECT_TIMEOUT` (TCP probe, default 3 s).

If a tool call reports `Cannot reach Chrome ... (timed out)` while
`chrome_status` says `connected`, another program may be competing for the
port; check `chrome://inspect` or `curl http://127.0.0.1:9222/json/version`.

### Reconnects are automatic

The server is long-lived, but Chrome may exit between tool calls. When that
happens the cached DevTools connection is closed, and the next call:

1. discards the stale connection,
2. relaunches Chrome with the **same launch options** you used last time
   (including `user_data_dir`, which keeps it off your daily profile),
3. returns normally.

If the relaunch cannot win the port because a normal Chrome window is open, you
get the explicit "a running Chrome silently ignores --remote-debugging-port"
message rather than a hang.

## Notes and limits

- Only one DevTools connection is kept per process; pages are multiplexed with
  flat sessions.
- Chrome refuses a second `--remote-debugging-port` on an existing profile. Close
  the running Chrome or pass a separate `user_data_dir`.
- Chrome blocks debugging on some pages (`chrome://`, the Web Store); the tools
  report a normal error there.
- A running Chrome ignores new debug flags, so automation normally uses the
  isolated profile described above.
- `page_screenshot` writes the PNG to disk and returns the path, keeping image
  bytes out of the model context.
