"""Offline tests for the Chrome DevTools MCP server.

These cover the protocol layer and the pure helpers; they never start Chrome.

    python -m unittest discover -s tests
"""

import io
import json
import os
import socket
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from chrome_mcp import browser, tools  # noqa: E402
from chrome_mcp.protocol import McpServer  # noqa: E402


class ScriptBodyTests(unittest.TestCase):
    def test_expression_is_returned(self):
        self.assertEqual(browser._script_body("document.title"), "return (document.title);")

    def test_trailing_semicolon_is_trimmed(self):
        self.assertEqual(browser._script_body("42;"), "return (42);")

    def test_statement_blocks_are_passed_through(self):
        for snippet in ("const a = 1; return a;", "if (a) { return 1; }", "return 5;"):
            self.assertEqual(browser._script_body(snippet), snippet)

    def test_empty_snippet_returns_undefined(self):
        self.assertEqual(browser._script_body("   "), "return undefined;")


class ProtocolTests(unittest.TestCase):
    def test_tools_list_matches_handlers(self):
        server = McpServer(name="test", version="0")
        tools.register(server)
        result = server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        listed = [tool["name"] for tool in result["result"]["tools"]]
        self.assertEqual(listed, [name for name, _, _, _ in tools.TOOLS])
        self.assertGreaterEqual(len(listed), 20)
        for tool in result["result"]["tools"]:
            self.assertEqual(tool["inputSchema"]["type"], "object")
            self.assertTrue(tool["description"])

    def test_initialize_echoes_protocol_version(self):
        server = McpServer(name="test", version="1.2.3")
        result = server.handle(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {"protocolVersion": "2024-11-05", "capabilities": {}},
            }
        )
        self.assertEqual(result["result"]["protocolVersion"], "2024-11-05")
        self.assertEqual(result["result"]["serverInfo"]["name"], "test")
        self.assertIn("tools", result["result"]["capabilities"])

    def test_unknown_method_is_an_error(self):
        server = McpServer(name="test", version="0")
        result = server.handle({"jsonrpc": "2.0", "id": 7, "method": "nope"})
        self.assertEqual(result["error"]["code"], -32601)

    def test_notifications_get_no_response(self):
        server = McpServer(name="test", version="0")
        self.assertIsNone(
            server.handle({"jsonrpc": "2.0", "method": "notifications/initialized"})
        )

    def test_unknown_tool_reports_rpc_error(self):
        server = McpServer(name="test", version="0")
        tools.register(server)
        result = server.handle(
            {
                "jsonrpc": "2.0",
                "id": 9,
                "method": "tools/call",
                "params": {"name": "does_not_exist", "arguments": {}},
            }
        )
        self.assertEqual(result["error"]["code"], -32602)

    def test_stdio_round_trip(self):
        server = McpServer(name="test", version="0")
        tools.register(server)
        request = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}) + "\n"
        stdin = io.StringIO(request)
        stdout = io.StringIO()
        self.assertEqual(server.serve_forever(stdin=stdin, stdout=stdout), 0)
        response = json.loads(stdout.getvalue().strip())
        self.assertEqual(response["id"], 1)
        self.assertIn("tools", response["result"])


class ArgumentValidationTests(unittest.TestCase):
    def test_missing_expression_is_rejected(self):
        with self.assertRaises(Exception) as ctx:
            browser.page_evaluate({})
        self.assertIn("expression", str(ctx.exception))

    def test_wait_for_requires_a_probe(self):
        with self.assertRaises(Exception) as ctx:
            browser.page_wait_for({})
        self.assertIn("selector", str(ctx.exception))


def _unused_port():
    """Return a loopback port that nothing is listening on."""
    probe = socket.socket()
    try:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]
    finally:
        probe.close()


class ConnectionDiagnosisTests(unittest.TestCase):
    """chrome_status must report state instead of raising on a cold start."""

    def setUp(self):
        self._port = browser.BROWSER.port
        self._client = browser.BROWSER._client

    def tearDown(self):
        browser.BROWSER.port = self._port
        browser.BROWSER._client = self._client

    def test_dead_port_reports_not_running(self):
        from chrome_mcp import cdp

        browser.BROWSER.port = _unused_port()
        browser.BROWSER._client = None
        status = browser.chrome_status({})
        self.assertFalse(status["connected"])
        self.assertEqual(status["state"], "not-running")
        self.assertIn("nextStep", status)

    def test_unreachable_and_not_debugging_are_distinct(self):
        from chrome_mcp import cdp

        self.assertFalse(issubclass(cdp.ChromeUnreachable, cdp.ChromeNotDebugging))
        self.assertFalse(issubclass(cdp.ChromeNotDebugging, cdp.ChromeUnreachable))
        for error in (cdp.ChromeUnreachable, cdp.ChromeNotDebugging):
            self.assertTrue(issubclass(error, cdp.CdpError))

    def test_port_probe_returns_bool(self):
        from chrome_mcp import cdp

        self.assertFalse(cdp._port_is_open(_unused_port(), timeout=4))


class ReconnectTests(unittest.TestCase):
    """A stale cached client must be replaced instead of raising."""

    def setUp(self):
        self._port = browser.BROWSER.port
        self._client = browser.BROWSER._client
        self._options = browser.BROWSER._launch_options
        self._enabled = set(browser.BROWSER._enabled)

    def tearDown(self):
        browser.BROWSER.port = self._port
        browser.BROWSER._client = self._client
        browser.BROWSER._launch_options = self._options
        browser.BROWSER._enabled.clear()
        browser.BROWSER._enabled.update(self._enabled)

    def test_launch_options_are_remembered(self):
        # launch() records options before doing anything else, so a later
        # reconnect can restart the same isolated profile. Patch out the
        # actual process start so the test never spawns Chrome.
        browser.BROWSER._launch_options = {}
        original = browser.BROWSER._spawn_if_needed
        calls = []

        def fake_spawn():
            calls.append(browser.BROWSER._launch_options.copy())
            raise browser.CdpError("stubbed")

        browser.BROWSER._spawn_if_needed = fake_spawn
        try:
            browser.BROWSER.launch(user_data_dir=r"D:\\tmp\\profile-x", headless=True)
        except browser.CdpError:
            pass
        finally:
            browser.BROWSER._spawn_if_needed = original
        self.assertEqual(browser.BROWSER._launch_options["user_data_dir"], r"D:\\tmp\\profile-x")
        self.assertTrue(browser.BROWSER._launch_options["headless"])

    def test_closed_client_is_discarded(self):
        class FakeSocket:
            closed = True

        class FakeClient:
            is_closed = True

            def close(self):
                pass

        browser.BROWSER._client = FakeClient()
        browser.BROWSER._enabled.add("t")
        browser.BROWSER._reset()
        self.assertIsNone(browser.BROWSER._client)
        self.assertEqual(len(browser.BROWSER._enabled), 0)


if __name__ == "__main__":
    unittest.main()
