# DSH Toolkit

A small collection of plugins, MCP servers, skills and a browser extension for
**DeepSeek Harness (DSH)**, kept in one repository so they are easy to install and
maintain together.

Everything here is self-contained: no generated build output, no databases, no
customer data, and no credentials. Every example uses placeholders such as
`<WORKSPACE>`, `<PYTHON>`, `<DB_HOST>` or `example.test`.

## Contents

| Directory | Kind | What it does |
| --- | --- | --- |
| [`chrome-mcp`](chrome-mcp) | MCP server (Python) | Drives Google Chrome over the DevTools Protocol: 21 tools for opening pages, reading, clicking, typing, scrolling, running JavaScript and taking screenshots |
| [`dsh-hermes-skill-plugin`](dsh-hermes-skill-plugin) | DSH plugin | Imports Hermes Agent skills into DSH as a read-only recursive skill provider, with a Settings inventory |
| [`dsh-powershell-plugin`](dsh-powershell-plugin) | DSH plugin | Runs PowerShell on the DSH host: a `run_powershell` agent tool plus a Settings page |
| [`dsh-skill-manager-plugin`](dsh-skill-manager-plugin) | DSH plugin | Manage local DSH skills from Settings, and let the agent create, update and delete them through `skill_manage` |
| [`page-shot`](page-shot) | Browser extension | Manifest V3 page-screenshot extension for Chrome and Edge: viewport, full page, preview, download and copy to clipboard |
| [`session-overview`](session-overview) | DSH plugin | Adds an Overview tab to the session view row: model route, turns and steps, model and tool time, token usage, cache hits, throughput and context estimate |
| [`.dsh/skills/github-safe-publish`](.dsh/skills/github-safe-publish) | DSH skill | A pre-push gate that scans for credentials and personal data, classifies findings and verifies the staged content before publishing |

## Install

Each directory has its own `README.md` (and often `docs/DETAIL.md`) with the
concrete install, configuration and verification steps.

DSH plugins mount through their own `cordis.patch.yml`; install them into a DSH
profile as bundles. MCP servers are wired up with the snippets under each
server's `examples/` directory.

## Safety

- No secrets, tokens, `.env` files, dumps, logs or personal data are included.
- Committed examples use placeholders; test fixtures use synthetic values.
- The bundled `github-safe-publish` skill documents the scan-and-review gate used
  before publishing this repository.

## License

MIT. See [LICENSE](LICENSE).
