#!/usr/bin/env python3
"""Executable entry point for the Chrome DevTools MCP stdio server.

Run with either:
    python server.py
    uv run --script server.py

Requires Python >= 3.8 and Node.js >= 22 on PATH (used only as the DevTools
WebSocket bridge, so no third-party Python packages are needed).
"""

import sys

from chrome_mcp.__main__ import main

if __name__ == "__main__":
    sys.exit(main())
