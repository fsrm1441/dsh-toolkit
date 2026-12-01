# Hermes 技能导入实现细节

## 组成

- `index.js`：注册只读 `ctx.skills` provider；如果挂载了
  `ctx.connection`，再注册一个设置页路由。
- `client.js`：注册 **设置 -> Hermes 技能**，读取
  `GET /api/hermes-skill.status` 并展示清单。
- `cordis.patch.yml`：把 Host 行插入为 `hermes-skill`。

## 源文件

| 文件 | 作用 |
|---|---|
| `index.js` | 插件入口、provider、兼容说明、状态路由 |
| `lib/yaml.js` | 小型 YAML 子集解析器；本地 bundle 无法直接 import 宿主的 YAML 包 |
| `lib/frontmatter.js` | Hermes frontmatter 提取、DSH 字段投影、平台/环境过滤 |
| `lib/config.js` | 配置校验、Hermes home、`config.yaml` 的 `skills:` 子树、根目录解析 |
| `lib/discovery.js` | 递归扫描、support 目录剪枝、诊断、同名解析 |
| `lib/watch.js` | 轮询签名与 `fs/observed` 失效 |
| `client.js` | 只读设置页 |

## 为什么需要单独 provider

`@deepseek-ai/dsh-skill-filesystem` 只支持：

```text
<root>/<name>/SKILL.md
<root>/<name>.md
```

Hermes 使用：

```text
<root>/<category>/<skill>/SKILL.md
<root>/<category>/<skill>/references/...
<root>/<category>/<skill>/scripts/...
<root>/<category>/DESCRIPTION.md
```

并且使用 `metadata.hermes.*`、`platforms:`、`environments:` 以及不同的同名
解析策略。Provider 是正确的扩展点：合并、校验、调用策略和加载仍由 DSH
技能注册表负责。

## Provider 契约

`list(options)`：

1. 根据 `options.cwd` 解析根目录；
2. 递归扫描 `SKILL.md` 和旧的扁平 `.md`；
3. 解析 frontmatter 并构造 `SkillCandidate`；
4. 应用平台、环境、禁用规则；
5. 按层级和“完全相同副本”规则解析同名技能；
6. 按名称排序返回候选；如果某个根目录读取失败，返回
   `{ candidates, complete: false }`；
7. 把轮询 watcher 挂到当前根目录。

`get(candidate, options)`：

1. 重新读取文件（正文从不缓存）；
2. 重新解析并校验当前 frontmatter；
3. 返回 `SkillDefinition`，`resourceBase` 指向技能目录；
4. 除非禁用，否则在正文前加兼容说明；
5. 文件消失、超过 `maxSkillBytes` 或解析失败时返回 `undefined`。

注册表会校验加载出的名称是否仍与候选一致；重命名会自动使目录缓存失效。

## 发现规则

- 排除目录与 Hermes 一致：`.git`、`.github`、`.hub`、`.archive`、
  `.curator_backups`、`.locks`、`.hermes-dist`、依赖和缓存目录。
- 一个目录包含 `SKILL.md` 后，它的 `references/`、`templates/`、
  `assets/`、`scripts/` 子目录不再作为独立技能扫描。
- `DESCRIPTION.md`、`README.md`、`INDEX.md`、`CLAUDE.md`、`AGENTS.md`
  不会被当作扁平技能。
- 没有 frontmatter 的扁平 `.md` 静默忽略；有 frontmatter 但名称非法会记录诊断。
- 跟随符号链接，并用 realpath 做环检测。
- 根目录不存在是合法的空结果；其他读取错误会把本次观察标记为不完整，
  让注册表保留上一次可用目录。

## 同名解析

按声明名称分组，排序键：

1. 层级：project `0`、user `1`、create_dir `2`、external `3`、extra `4`、
   bundled `5`；
2. 同层级内的 root rank；
3. `SKILL.md` 优先于扁平 `.md`；
4. 相对路径。

最佳层级只有一个候选时直接胜出。最佳层级有多个候选时，只有“同一根目录且
内容完全相同”才选择排序最靠前的副本；否则所有候选标记为 `ambiguous`，
都不暴露。低层级候选标记为 `shadowed`。两种情况都会在设置页显示诊断。

这与 Hermes 的路径别名不同：DSH 技能名必须是 kebab-case，因此无法用
`category/name` 这种路径形式寻址同名技能。

## YAML 解析器

宿主没有向本地 bundle 的模块图暴露 `yaml`。为了避免 vendor 完整解析器或
依赖宿主私有 `node_modules`，`lib/yaml.js` 实现了 Hermes 实际使用的子集：

- 缩进 mapping / sequence；
- 嵌套 map 和 list of maps；
- flow list / flow map；
- 单双引号标量和常见转义；
- plain、literal（`|`）、folded（`>`）标量及 chomping；
- 注释、布尔、null、整数、浮点数。

它会拒绝 anchor、alias、多文档流和不支持的 tag，而不是静默给出错误值。
测试中已与 PyYAML 在已安装 Hermes 技能语料上对齐。

## 设置路由

| 路由 | 方法 | 用途 |
|---|---|---|
| `/api/hermes-skill.status` | GET | 按 `?cwd=` 返回只读清单 |

响应包含 `roots`、`skills`、`diagnostics`、`counts`、`truncated`、
`complete`，以及解析后的 `hermesHome`/`projectRoot`/`configPath`。
永远不返回文件正文。

## `config.yaml` 处理

只解析顶层 `skills:` 子树：先提取该块，再交给同一个 YAML 子集解析器，
因此 Hermes 的其他配置不会影响技能发现。识别字段：

- `disabled`；
- `platform_disabled.<platform>`；
- `external_dirs`；
- `create_dir`；
- `trusted_project_dirs`。

路径会展开 `~`、`$VAR`、`${VAR}`、`%VAR%`，非绝对路径按 `HERMES_HOME`
解析。

## 监听

本地 bundle 不能依赖宿主的 Chokidar。watcher 每隔 `watchIntervalMs`
计算所有根目录加 `config.yaml` 的 `(path, mtime, size)` 签名，发生变化的批次
调用一次注册时拿到的 `invalidate()`。`fs/observed` 的 write/edit 提示会立即
失效。

第一次轮询只建立基线，不触发失效，避免启动时重复追加技能目录。轮询失败会
记录日志并在下一个间隔重试。

## 安全边界

- 只读：不会对 Hermes 根目录执行 `writeFile`、`mkdir`、`rm` 或 rename。
- 根目录来自配置；设置路由只接受工作区路径，不接受任意文件路径。
- 文件读取受 `maxSkillBytes` 限制。
- 项目根目录可通过 `requireProjectTrust` 采用 Hermes 的严格信任策略；默认
  与 DSH 现有项目技能行为一致。
- 技能正文会成为模型输入。安装本插件意味着信任被扫描根目录中的技能作者。
