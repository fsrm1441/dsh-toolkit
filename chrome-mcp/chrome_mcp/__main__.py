"""CLI entry point: wire the tools onto the stdio server and run it."""

from __future__ import annotations

import argparse
import sys

from . import __version__
from . import browser, tools
from .protocol import McpServer, log


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        prog="chrome-mcp",
        description="MCP stdio server that drives Google Chrome over the DevTools Protocol.",
    )
    parser.add_argument("--port", type=int, default=None, help="Remote debugging port (default 9222).")
    parser.add_argument("--version", action="store_true", help="Print the version and exit.")
    parser.add_argument("--list-tools", action="store_true", help="Print tool names and exit.")
    args = parser.parse_args(argv)

    if args.version:
        print(__version__)
        return 0
    if args.port:
        browser.BROWSER.port = args.port

    server = McpServer(name="chrome-mcp", version=__version__)
    tools.register(server)

    if args.list_tools:
        print("\n".join(name for name, _, _, _ in tools.TOOLS))
        return 0

    try:
        return server.serve_forever()
    finally:
        log("shutting down")


if __name__ == "__main__":
    sys.exit(main())
