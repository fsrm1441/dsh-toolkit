# DSH Toolkit

一组围绕 **DeepSeek Harness (DSH)** 的插件、MCP 服务、技能与浏览器扩展，集中在一个仓库维护。
Everything here is self-contained: no build output, no databases, no customer data, and
no credentials. Every example uses placeholders such as `<WORKSPACE>`, `<PYTHON>`,
`<DB_HOST>` or `example.test`.

## 中文

### 内容

| 目录 | 类型 | 说明 |
| --- | --- | --- |
| [`chrome-mcp`](chrome-mcp) | MCP 服务（Python） | 通过 Chrome DevTools Protocol 驱动 Chrome：21 个工具，可打开页面、读取、点击、输入、滚动、执行 JS、截图 |
| [`dsh-hermes-skill-plugin`](dsh-hermes-skill-plugin) | DSH 插件 | 把 Hermes Agent 技能导入 DSH：只读递归技能提供器，并在 Settings 中提供清单 |
| [`dsh-powershell-plugin`](dsh-powershell-plugin) | DSH 插件 | 在 DSH 主机上执行 PowerShell：`run_powershell` 工具 + Settings 页面 |
| [`dsh-skill-manager-plugin`](dsh-skill-manager-plugin) | DSH 插件 | 在 Settings 中管理本地技能，并让 agent 通过 `skill_manage` 增删改 |
| [`page-shot`](page-shot) | 浏览器扩展 | Chrome / Edge Manifest V3 截图扩展：可视区域、整页、预览、下载、复制到剪贴板 |
| [`session-overview`](session-overview) | DSH 插件 | 在会话视图行增加 Overview 页签：模型路由、轮次与步骤、耗时、token 用量、缓存命中、吞吐与上下文估算 |
| [`.dsh/skills/github-safe-publish`](.dsh/skills/github-safe-publish) | DSH 技能 | 发布前的安全门禁：扫描凭据与个人信息、分级复核，再验证待推送内容 |

### 安装

每个目录都有自己的 `README.md`（部分还有 `docs/DETAIL.md`），说明安装、配置与验证步骤。

DSH 插件通过自带的 `cordis.patch.yml` 挂载，按 bundle 安装到 DSH profile；
MCP 服务按各目录 `examples/` 中的配置片段接入。

### 安全约定

- 不包含密钥、token、`.env`、数据库导出、日志或个人数据。
- 示例统一使用占位符，测试数据均为合成值。
- 仓库内附的 `github-safe-publish` 技能就是发布本仓库前使用的检查流程。

### 许可证

MIT，见 [LICENSE](LICENSE)。

## English

### Contents

| Directory | Kind | What it does |
| --- | --- | --- |
| [`chrome-mcp`](chrome-mcp) | MCP server (Python) | Drives Google Chrome over the DevTools Protocol: 21 tools for opening pages, reading, clicking, typing, scrolling, running JavaScript and taking screenshots |
| [`dsh-hermes-skill-plugin`](dsh-hermes-skill-plugin) | DSH plugin | Imports Hermes Agent skills into DSH as a read-only recursive skill provider, with a Settings inventory |
| [`dsh-powershell-plugin`](dsh-powershell-plugin) | DSH plugin | Runs PowerShell on the DSH host: a `run_powershell` agent tool plus a Settings page |
| [`dsh-skill-manager-plugin`](dsh-skill-manager-plugin) | DSH plugin | Manage local DSH skills from Settings, and let the agent create, update and delete them through `skill_manage` |
| [`page-shot`](page-shot) | Browser extension | Manifest V3 page-screenshot extension for Chrome and Edge: viewport, full page, preview, download and copy to clipboard |
| [`session-overview`](session-overview) | DSH plugin | Adds an Overview tab to the session view row: model route, turns and steps, model and tool time, token usage, cache hits, throughput and context estimate |
| [`.dsh/skills/github-safe-publish`](.dsh/skills/github-safe-publish) | DSH skill | A pre-push gate that scans for credentials and personal data, classifies findings and verifies the staged content before publishing |

### Install

Each directory has its own `README.md` (and often `docs/DETAIL.md`) with the concrete
install, configuration and verification steps.

DSH plugins mount through their own `cordis.patch.yml`; install them into a DSH profile
as bundles. MCP servers are wired up with the snippets under each server's `examples/`
directory.

### Safety

- No secrets, tokens, `.env` files, dumps, logs or personal data are included.
- Committed examples use placeholders; test fixtures use synthetic values.
- The bundled `github-safe-publish` skill documents the scan-and-review gate used before
  publishing this repository.

### License

MIT. See [LICENSE](LICENSE).
