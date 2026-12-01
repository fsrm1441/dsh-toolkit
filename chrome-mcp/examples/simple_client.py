"""Minimal stdio MCP client for manual testing.

Launches the server, starts headless Chrome, reads a page, and prints what the
agent would see. Run it from the chrome-mcp directory:

    <PYTHON> examples/simple_client.py https://example.com
"""

import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = os.path.join(HERE, "server.py")


class MiniClient:
    def __init__(self, port=9222):
        self.proc = subprocess.Popen(
            [sys.executable, SERVER, "--port", str(port)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=sys.stderr,
            text=True,
            encoding="utf-8",
        )
        self.next_id = 0

    def request(self, method, params=None):
        self.next_id += 1
        message = {"jsonrpc": "2.0", "id": self.next_id, "method": method, "params": params or {}}
        self.proc.stdin.write(json.dumps(message) + "\n")
        self.proc.stdin.flush()
        return json.loads(self.proc.stdout.readline())

    def call(self, name, arguments=None):
        response = self.request("tools/call", {"name": name, "arguments": arguments or {}})
        result = response.get("result", {})
        if result.get("isError"):
            raise RuntimeError(result["content"][0]["text"])
        return result.get("structuredContent") or result.get("content", [{}])[0].get("text")

    def close(self):
        self.proc.stdin.close()
        self.proc.terminate()
        self.proc.wait(timeout=10)


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else "https://example.com"
    client = MiniClient()
    try:
        print("initialize:", client.request(
            "initialize", {"protocolVersion": "2024-11-05", "capabilities": {}}
        )["result"]["serverInfo"])
        print("launch:", client.call("chrome_launch", {"headless": True}))
        print("navigate:", client.call("page_navigate", {"url": url}))
        snapshot = client.call("page_snapshot")
        print("title:", snapshot["title"])
        print(snapshot["text"][:1500])
        shot = client.call("page_screenshot", {"save_path": os.path.join(HERE, "example.png")})
        print("screenshot:", shot["savedTo"], shot["sizeBytes"], "bytes")
    finally:
        client.close()


if __name__ == "__main__":
    main()
