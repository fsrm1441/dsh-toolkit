# 技能管理工具详情

## 组成

本 bundle 包含两部分：

- `index.js` 注册 `skill_manage` Agent 工具，并在挂载 `ctx.connection` 时注册四个同源设置路由。
- `client.js` 注册 **设置 → 技能** 页面，通过上述路由完成列表、读取、保存和删除。

`cordis.patch.yml` 以 `skill-manager` 为 id 插入 Host 行。

## 管理范围

工具只管理 `dsh-skill-filesystem` 扫描的四个本地根目录，支持两种技能格式：

```text
<root>/<name>/SKILL.md   目录包
<root>/<name>.md         单文件
```

项目根目录从 Agent 会话 cwd（工具调用）或设置页工作区字段向上查找最近的 `.git`。用户根目录来自 `DSH_HOME`/`~/.dsh` 与 `DSH_AGENTS_HOME`/`~/.agents`。

## 工具约定

| Action | 必填参数 | 结果 |
|---|---|---|
| `list` | — | 工作区、根目录、技能摘要、诊断、截断标记 |
| `get` | `name` | 完整 Markdown、frontmatter 与正文 |
| `create` | `name`、`description`、`body` | 新技能的标识与路径 |
| `update` | `name` 及至少一个可编辑字段 | 更新后的技能标识 |
| `patch` | `name`、`oldText`、`newText` | 替换次数与更新后的标识 |
| `delete` | `name`、`confirm: true` | 被删除技能的名称、根目录、范围、格式、路径 |

可选参数：`scope`、`root`、`format`、`whenToUse`、`modelInvocable`、`userInvocable`、`replaceAll`、`cwd`。`patch` 只修改正文；片段不唯一时必须显式设置 `replaceAll: true`。

同名技能存在于多个根目录时，`get`、`update`、`delete` 会返回冲突的根目录 id，不会猜测目标。`list` 可用 `scope` 或 `root` 过滤。

## 写入安全

- 名称必须匹配 `^[a-z0-9]+(?:-[a-z0-9]+)*$`。
- 生成路径必须位于所选根目录的直接子项中。
- 不写入或删除符号链接技能。
- 创建前检查目标是否已存在。
- 使用同目录临时文件加 rename 发布写入。
- 删除必须 `confirm: true`，目录包在确认布局后才递归移除。
- 读写均受 `maxSkillBytes` 限制。

## Frontmatter 处理

创建时输出规范的 `name`、`description`、可选 `whenToUse`，以及仅在禁用时出现的 `disable-model-invocation`/`user-invocable`。更新时保留无关的顶层字段及顺序，只修改调用方给出的字段。正文独更新沿用现有正文。

解析器支持本工具涉及的带引号标量、普通标量和字面/折叠块标量，并用与文件系统提供方一致的严格布尔拼写校验调用策略。

## 设置路由

| 路由 | 方法 | 用途 |
|---|---|---|
| `/api/skill-manager.status` | GET | 按 `cwd`、可选 `scope` 列出技能。 |
| `/api/skill-manager.get` | GET | 按 `name`、可选 `root` 与 `cwd` 读取技能。 |
| `/api/skill-manager.save` | POST | `action: create` 创建或 `action: update` 更新。 |
| `/api/skill-manager.delete` | POST | `confirm: true` 删除。 |

路由均为同源并由 DSH 浏览器连接认证，返回 `cache-control: no-store`，请求体上限 2 MiB，失败返回 `{ error }`。

## 限制

- 只管理四个默认本地根目录；custom 与 bundled provider 为只读。
- 无效技能会展示，但需先在外部修复后才能通过编辑器更新。
- 正在运行的模型步骤会保留旧技能目录，直到文件系统 watcher 失效并在下一步重发。
- 不提供重命名；请新建后删除旧技能。
- 设置页使用工作区路径字段，因为设置分区不绑定单个活动会话。