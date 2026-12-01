"""Minimal MCP stdio / JSON-RPC 2.0 transport.

Implements just enough of the Model Context Protocol to host tools without
pulling in the MCP SDK: one line-delimited JSON message per line on stdin and
stdout, newline-delimited JSON-RPC.

Nothing is written to stdout except protocol messages; all logging goes to
stderr so the client's transport stays clean.
"""

from __future__ import annotations

import json
import sys
import traceback
from typing import Any, Callable, Dict, List, Optional

PROTOCOL_VERSION = "2024-11-05"
SERVER_NAME = "chrome-mcp"
SERVER_TITLE = "Chrome DevTools"

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
INTERNAL_ERROR = -32603


def log(message: str) -> None:
    """Write a diagnostic line to stderr (never stdout)."""
    print("[chrome-mcp] " + message, file=sys.stderr, flush=True)


class RpcError(Exception):
    """An error that is reported back to the client as a JSON-RPC error."""

    def __init__(self, code: int, message: str, data: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


class McpServer:
    """Routes JSON-RPC requests to registered tool handlers."""

    def __init__(self, name: str = SERVER_NAME, version: str = "0.0.0") -> None:
        self.name = name
        self.version = version
        self._tools: Dict[str, Dict[str, Any]] = {}
        self._handlers: Dict[str, Callable[[Dict[str, Any]], Any]] = {}

    # -- tool registration -------------------------------------------------
    def tool(
        self,
        name: str,
        description: str,
        input_schema: Dict[str, Any],
        handler: Callable[[Dict[str, Any]], Any],
    ) -> None:
        self._tools[name] = {
            "name": name,
            "description": description,
            "inputSchema": input_schema,
        }
        self._handlers[name] = handler

    # -- dispatch ----------------------------------------------------------
    def handle(self, message: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Handle one decoded JSON-RPC message; return a response or None."""
        method = message.get("method")
        msg_id = message.get("id")
        params = message.get("params") or {}
        is_notification = "id" not in message

        try:
            if method == "initialize":
                result = self._initialize(params)
            elif method == "ping":
                result = {}
            elif method == "tools/list":
                result = {"tools": list(self._tools.values())}
            elif method == "tools/call":
                result = self._call_tool(params)
            elif is_notification:
                # notifications/initialized, notifications/cancelled, ...
                return None
            else:
                raise RpcError(METHOD_NOT_FOUND, "Unknown method: %s" % method)
        except RpcError as error:
            if is_notification:
                return None
            return _error(msg_id, error.code, error.message, error.data)
        except Exception as error:  # noqa: BLE001 - report anything unexpected
            log("Unhandled error in %s: %s" % (method, error))
            traceback.print_exc(file=sys.stderr)
            if is_notification:
                return None
            return _error(msg_id, INTERNAL_ERROR, str(error))

        if is_notification:
            return None
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    def _initialize(self, params: Dict[str, Any]) -> Dict[str, Any]:
        requested = params.get("protocolVersion")
        return {
            "protocolVersion": requested or PROTOCOL_VERSION,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": self.name, "version": self.version},
            "instructions": (
                "Drive Google Chrome through the Chrome DevTools Protocol. "
                "Call chrome_status first to check the connection and list open "
                "tabs, then use browser_* and page_* tools."
            ),
        }

    def _call_tool(self, params: Dict[str, Any]) -> Dict[str, Any]:
        name = params.get("name")
        arguments = params.get("arguments") or {}
        handler = self._handlers.get(name)
        if handler is None:
            raise RpcError(INVALID_PARAMS, "Unknown tool: %s" % name)
        if not isinstance(arguments, dict):
            raise RpcError(INVALID_PARAMS, "arguments must be an object")

        try:
            payload = handler(arguments)
        except RpcError:
            raise
        except Exception as error:  # noqa: BLE001 - surface as tool error
            return {
                "content": [{"type": "text", "text": _error_text(error)}],
                "isError": True,
            }

        return _to_tool_result(payload)

    # -- stdio loop --------------------------------------------------------
    def serve_forever(self, stdin=None, stdout=None) -> int:
        stdin = stdin or sys.stdin
        stdout = stdout or sys.stdout
        log("%s %s ready (stdio)" % (self.name, self.version))

        for raw in stdin:
            line = raw.strip()
            if not line:
                continue
            try:
                message = json.loads(line)
            except ValueError as error:
                _write(stdout, _error(None, PARSE_ERROR, "Parse error: %s" % error))
                continue

            if isinstance(message, list):
                responses = [self.handle(item) for item in message if isinstance(item, dict)]
                responses = [item for item in responses if item is not None]
                if responses:
                    _write(stdout, responses)
                continue

            if not isinstance(message, dict):
                _write(stdout, _error(None, INVALID_REQUEST, "Invalid request"))
                continue

            response = self.handle(message)
            if response is not None:
                _write(stdout, response)
        return 0


def _write(stdout, payload: Any) -> None:
    stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    stdout.flush()


def _error(msg_id: Any, code: int, message: str, data: Any = None) -> Dict[str, Any]:
    error: Dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        error["data"] = data
    return {"jsonrpc": "2.0", "id": msg_id, "error": error}


def _error_text(error: Exception) -> str:
    """Turn an exception into a readable, actionable tool error."""
    return str(error) or error.__class__.__name__


def _to_tool_result(payload: Any) -> Dict[str, Any]:
    """Normalise a handler result into an MCP ``CallToolResult``.

    Handlers may return:
      * a string              -> single text block
      * a list of strings     -> multiple text blocks
      * a dict with "text"/"image" keys -> custom blocks
      * any dict / list       -> JSON text block (also structuredContent)
    """
    if isinstance(payload, str):
        return {"content": [{"type": "text", "text": payload}]}

    if isinstance(payload, dict) and "content" in payload:
        return payload

    if isinstance(payload, (dict, list)):
        text = json.dumps(payload, ensure_ascii=False, indent=2)
        result: Dict[str, Any] = {"content": [{"type": "text", "text": text}]}
        if isinstance(payload, dict):
            result["structuredContent"] = payload
        return result

    return {"content": [{"type": "text", "text": str(payload)}]}
