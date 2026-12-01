# DSH 的 Hermes 技能导入插件

把 **Hermes Agent** 的技能以只读方式导入 DSH：注册一个 `ctx.skills`
provider，并在 **设置 -> Hermes 技能** 增加一个清单页面。

Hermes 的技能目录是递归分类结构（`skills/<分类>/<技能>/SKILL.md`），
frontmatter 字段也和 DSH 不同。直接把 `dsh-skill-filesystem` 的
`customSkillDirs` 指向 Hermes 根目录并不够：它只扫描一层，而且只认 DSH
字段。本插件实现了 Hermes 的目录和元数据语义：

- 递归发现分类/技能，兼容旧的扁平 `<name>.md`；
- 识别 Hermes frontmatter（`version`、`author`、`license`、`platforms`、
  `metadata.hermes.*`、`prerequisites`、环境变量声明、blueprint 等）；
- 支持 Hermes 的可见性规则（`platforms`、`environments`、
  `skills.disabled`、按平台禁用）；
- 按 Hermes 的 project > user > create_dir > external 优先级处理同名技能；
- `resourceBase` 指向真实技能目录，`references/`、`scripts/`、`assets/`
  仍可正常读取；
- 轮询技能文件和 `config.yaml`，变化后让 DSH 技能目录刷新；
- 设置页只读展示根目录、技能状态和诊断信息。

插件不会创建、修改、重命名或删除任何 Hermes 文件。

## 依赖

先挂载 DSH 技能注册表，再挂载本插件：

```yaml
- name: '@deepseek-ai/dsh-skill'
- name: '@local/dsh-hermes-skill'
# 可选：让模型看到技能目录并使用 `skill` 工具
- name: '@deepseek-ai/dsh-tool-skill'
```

`@deepseek-ai/dsh-skill-filesystem` 不是必需的，可以和本插件同时挂载，
用来继续加载普通 DSH 技能。

## 安装

在 **插件 -> 添加插件** 中选择本目录作为本地 bundle。补丁会把 Host 行
插入为 `hermes-skill`。

也可以在 profile patch 中直接配置：

```yaml
- insert:
    - id: hermes-skill
      name: '@local/dsh-hermes-skill'
      config:
        hermesHome: 'C:\Users\me\AppData\Local\hermes'
```

## 扫描哪些目录

| Root id | 范围 | 路径 | Rank |
|---|---|---|---|
| `project-hermes` | 项目 | `<projectRoot>/.hermes/skills` | 120 |
| `project-agents-hermes` | 项目 | `<projectRoot>/.agents/skills` | 130 |
| `project-legacy-hermes` | 项目 | `<projectRoot>/.hermes-skills` | 140 |
| `user-hermes` | 用户 | `<hermesHome>/skills` | 420 |
| `create-dir-hermes` | 用户 | Hermes 配置的 `skills.create_dir` | 430 |
| `external-hermes-*` | 用户 | `skills.external_dirs` | 440+ |
| `extra-hermes-*` | 用户 | 插件配置 `extraSkillDirs` | 450+ |
| `bundled-hermes-*` | 用户 | 插件配置 `bundledSkillDirs` | 610+ |

Rank 越小优先级越高。项目根目录默认从会话 cwd 向上找最近的 `.git`；
也可以用 `projectRoot` 固定。

`<hermesHome>` 依次取 `$HERMES_HOME`、Windows 的
`%LOCALAPPDATA%\hermes`、其他平台的 `~/.hermes`。

## Frontmatter 映射

| Hermes 字段 | DSH 结果 |
|---|---|
| `name` | `name`（必须是 kebab-case；缺失时用目录/文件名） |
| `description` | `description`（缺失时取正文第一个标题/段落） |
| `when_to_use`、`whenToUse`、`triggers` | `whenToUse` |
| `metadata.hermes.tags` | `metadata.hermes.tags` |
| `metadata.hermes.related_skills` | `metadata.hermes.relatedSkills` |
| `version`、`author`、`license`、`platforms`、`dependencies` | 保留在 `metadata.hermes` |
| `prerequisites`、`required_environment_variables`、`required_credential_files`、`metadata.hermes.config`、`blueprint` | 保留在 `metadata.hermes` |
| 完整 frontmatter | 保留在 `metadata.hermes.frontmatter` |

`disable-model-invocation` / `user-invocable`（以及 snake_case 别名）会被
识别；默认模型和用户都可调用。

加载技能时，默认会在正文前加一段很短的兼容说明，把 Hermes 工具名映射到
DSH 里最接近的工具（`terminal -> pwsh`/`bash`、`web_extract -> web fetch`、
`skill_view(..., file_path=...) -> 直接读文件`）。可用
`compatibilityNote: false` 关闭。

## 可见性与同名技能

- `platforms: [macos]` 的技能在非 macOS 上隐藏。
- `environments: [...]` 按 Hermes 的 offer-time 规则处理；未知环境标签默认放行。
- 读取 `<hermesHome>/config.yaml` 中的 `skills.disabled` 和
  `skills.platform_disabled`。
- `hermes-agent` 视为必备技能，不会被禁用。
- 同名技能按 project > user > create_dir > external > extra > bundled
  的层级解析；高层级覆盖低层级。
- 同一层级里两个内容不同的同名技能视为 **ambiguous**，两个都不暴露；
  设置页会显示冲突路径。这比猜测更安全。
- `DESCRIPTION.md`、`README.md` 等分类说明文件不会被当成扁平技能。

## 设置页

**设置 -> Hermes 技能** 展示：

- Hermes home、项目根目录、配置文件路径；
- 每个根目录是否存在、技能总数/可见数；
- 每个技能的分类、根目录、格式、标签和状态
  （`Visible`、`Shadowed`、`Ambiguous`、`Other platform`、`Disabled` 等）；
- 无效 frontmatter、非法名称、超大文件、平台/环境过滤、同名冲突、截断、
  项目未信任等诊断。

页面只调用 `GET /api/hermes-skill.status`，完全只读。

## 配置

所有字段可选；非法值会让插件激活失败。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `providerName` | `hermes` | `ctx.skills` 中的唯一 provider 名；`runtime` 保留 |
| `projectRoot` | 会话 cwd 最近的 `.git` 祖先 | 固定项目根目录 |
| `hermesHome` | `$HERMES_HOME` / 平台默认值 | Hermes home，其 `skills` 子目录会被扫描 |
| `includeProjectRoots` | `true` | 扫描 `.hermes/skills` 和 `.agents/skills` |
| `includeLegacyProjectRoot` | `true` | 扫描 `.hermes-skills` |
| `includeUserRoot` | `true` | 扫描 `<hermesHome>/skills` |
| `includeExternalDirs` | `true` | 扫描 `skills.external_dirs` |
| `includeCreateDir` | `true` | 扫描 `skills.create_dir` |
| `includeFlatSkills` | `true` | 发现旧的扁平 `<name>.md` |
| `readHermesConfig` | `true` | 读取 `<hermesHome>/config.yaml` 的 `skills.*` |
| `requireProjectTrust` | `false` | 只扫描 `skills.trusted_project_dirs` 中的项目 |
| `platformFilter` | `true` | 遵守 Hermes `platforms:` |
| `environmentFilter` | `true` | 遵守 Hermes `environments:` |
| `compatibilityNote` | `true` | 加载时加 Hermes 工具名兼容说明 |
| `watch` | `true` | 轮询根目录并在变化时刷新 |
| `watchIntervalMs` | `5000` | 轮询间隔（1000-60000） |
| `maxSkillBytes` | `2097152` | 单个技能文件大小上限（4 KiB-8 MiB） |
| `maxSkills` | `2000` | 最多返回多少个可见技能 |
| `maxDepth` | `20` | 最大递归深度 |
| `diagnosticsLimit` | `200` | 每次扫描保留的诊断条数上限 |
| `extraSkillDirs` | `[]` | 额外绝对技能根目录 |
| `bundledSkillDirs` | `[]` | 内置绝对技能根目录 |
| `trustedProjectDirs` | `[]` | 额外受信任的项目根目录 |
| `disabledSkills` | `[]` | 额外隐藏的技能名 |

### 项目信任

Hermes 默认只信任执行过 `hermes skills trust` 并写入
`skills.trusted_project_dirs` 的项目技能。DSH 本身会自动发现项目
`.agents/skills`，因此本插件默认 `requireProjectTrust: false`，与 DSH 行为
一致。设为 `true` 后改用 Hermes 的严格信任列表，并跳过未信任项目。

## 变更检测

provider 轮询一个轻量的 `(路径, mtime, size)` 签名，变化时调用注册时拿到的
`invalidate()`。`write`/`edit` 工具触发的 `fs/observed` 事件会立即失效，
下一次模型步骤会重新发布技能目录。

轮询是刻意选择：本地 bundle 无法可靠引用宿主安装树里的 Chokidar，而递归
`fs.watch` 并非所有平台都支持。代价是每个间隔一次元数据遍历，不读取正文。

## 限制

- `metadata.hermes.requires_toolsets`、`requires_tools`、
  `fallback_for_toolsets`、`fallback_for_tools` 只保留元数据，**不会强制执行**。
  DSH 工具名和 Hermes toolset 不是一一对应。
- `required_environment_variables`、`required_credential_files`、
  `metadata.hermes.config` 只保留为元数据；插件不会提示输入密钥、注入配置
  值或挂载凭证文件。
- Hermes 的路径别名（目录名、相对路径）不会作为 DSH 技能名暴露。DSH 只按
  声明的 kebab-case 名称寻址。
- 插件只读，不安装、归档、策展或编辑技能。
- 只扫描 `SKILL.md` 和旧的扁平 `.md`；Hermes 插件提供的命名空间技能和
  hub 状态不会导入。
- 单个技能格式错误会被跳过并记录诊断，不影响其他技能。

## 测试

```powershell
cd dsh-hermes-skill-plugin
node --test
```

测试覆盖 YAML 子集解析、frontmatter 映射、平台/环境过滤、递归发现、
同名解析、配置驱动的根目录、provider 契约、设置路由和前端 section。
如果本机安装了 Hermes，还会解析所有已安装 `SKILL.md` 的 frontmatter。
