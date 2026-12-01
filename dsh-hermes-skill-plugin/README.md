# Hermes skill import for DSH

Imports **Hermes Agent** skills into DSH as a read-only `ctx.skills`
provider and adds a **Settings -> Hermes skills** inventory.

Hermes stores skills recursively (`skills/<category>/<skill>/SKILL.md`) and
uses a different frontmatter vocabulary from DSH. Pointing
`dsh-skill-filesystem`'s `customSkillDirs` at a Hermes root is not enough: it
scans only direct children and expects DSH fields. This bundle implements the
Hermes layout instead:

- recursive category/skill discovery, including legacy flat `<name>.md`;
- Hermes frontmatter (`version`, `author`, `license`, `platforms`,
  `metadata.hermes.*`, prerequisites, required env vars, blueprints);
- Hermes visibility gates (`platforms`, `environments`, `skills.disabled`,
  per-platform disabled lists);
- Hermes precedence for same-name skills;
- resource bases that point at the real skill directory, so `references/`,
  `scripts/`, and `assets/` remain usable;
- a polling watcher that invalidates the DSH catalog when skill files or
  `config.yaml` change;
- a read-only Settings page with roots, hidden reasons, and diagnostics.

The plugin never writes, creates, renames, or deletes Hermes files.

## Requirements

Mount the DSH skill registry before this bundle:

```yaml
- name: '@deepseek-ai/dsh-skill'
- name: '@local/dsh-hermes-skill'
# Optional: model-facing skill catalog and `skill` loader
- name: '@deepseek-ai/dsh-tool-skill'
```

`@deepseek-ai/dsh-skill-filesystem` is not required. It can be mounted
alongside this provider for ordinary DSH skills.

## Install

Install this directory as a local DSH bundle from **Plugins -> Add plugin**.
The bundle patch inserts the Host row as `hermes-skill`.

A profile patch can also configure it directly:

```yaml
- insert:
    - id: hermes-skill
      name: '@local/dsh-hermes-skill'
      config:
        hermesHome: 'C:\Users\me\AppData\Local\hermes'
```

## What you get

### Skill discovery

| Root id | Scope | Path | Rank |
|---|---|---|---|
| `project-hermes` | project | `<projectRoot>/.hermes/skills` | 120 |
| `project-agents-hermes` | project | `<projectRoot>/.agents/skills` | 130 |
| `project-legacy-hermes` | project | `<projectRoot>/.hermes-skills` | 140 |
| `user-hermes` | user | `<hermesHome>/skills` | 420 |
| `create-dir-hermes` | user | `skills.create_dir` from Hermes config | 430 |
| `external-hermes-*` | user | `skills.external_dirs` | 440+ |
| `extra-hermes-*` | user | `extraSkillDirs` config | 450+ |
| `bundled-hermes-*` | user | `bundledSkillDirs` config | 610+ |

Lower ranks win. Project roots are resolved from the nearest `.git` ancestor
of the session cwd unless `projectRoot` is configured.

`<hermesHome>` defaults to `$HERMES_HOME`, then to
`%LOCALAPPDATA%\hermes` on Windows or `~/.hermes` elsewhere.

### Frontmatter mapping

| Hermes field | DSH result |
|---|---|
| `name` | `name` (kebab-case required; falls back to directory/file name) |
| `description` | `description` (falls back to the first heading/paragraph) |
| `when_to_use`, `whenToUse`, `triggers` | `whenToUse` |
| `metadata.hermes.tags` | `metadata.hermes.tags` |
| `metadata.hermes.related_skills` | `metadata.hermes.relatedSkills` |
| `version`, `author`, `license`, `platforms`, `dependencies` | preserved under `metadata.hermes` |
| `prerequisites`, `required_environment_variables`, `required_credential_files`, `metadata.hermes.config`, `blueprint` | preserved under `metadata.hermes` |
| whole frontmatter | preserved as `metadata.hermes.frontmatter` |

`disable-model-invocation` / `user-invocable` (and snake_case aliases) are
honored; omitted fields default to model-invocable and user-invocable.

The loaded body is the Markdown after the frontmatter. By default a short
compatibility note is prepended that maps Hermes tool names to the closest DSH
tools (`terminal -> pwsh`/`bash`, `web_extract -> web fetch`,
`skill_view(..., file_path=...) -> direct file read`). Disable it with
`compatibilityNote: false`.

### Visibility and duplicates

- `platforms: [macos]` skills are hidden on non-macOS hosts.
- `environments: [...]` uses Hermes' offer-time gate; unknown tags fail open.
- `skills.disabled` and `skills.platform_disabled` are read from
  `<hermesHome>/config.yaml`.
- `hermes-agent` is treated as essential and is never disabled.
- Same-name skills resolve by Hermes tier: project > user > create_dir >
  external > extra > bundled. A higher tier shadows lower tiers.
- Two different skills with the same name in the same tier are **ambiguous**
  and neither is exposed. This is safer than guessing, and the Settings page
  reports the competing paths.
- `DESCRIPTION.md`, `README.md`, and similar category documentation files are
  not mistaken for flat skills.

### Settings page

**Settings -> Hermes skills** shows:

- resolved Hermes home, project root, and config path;
- every root with existence and visible/total counts;
- every discovered skill with category, root, format, tags, and status
  (`Visible`, `Shadowed`, `Ambiguous`, `Other platform`, `Disabled`, etc.);
- diagnostic codes for invalid frontmatter, invalid names, oversized files,
  platform/environment gates, ambiguous names, truncation, and untrusted
  projects.

The page calls only `GET /api/hermes-skill.status`; it is read-only.

## Configuration

All fields are optional. Invalid values reject activation.

| Field | Default | Meaning |
|---|---|---|
| `providerName` | `hermes` | Unique provider name in `ctx.skills`; `runtime` is reserved |
| `projectRoot` | nearest `.git` ancestor of the lookup cwd | Fixed project root |
| `hermesHome` | `$HERMES_HOME` / platform default | Hermes home; its `skills` child is scanned |
| `includeProjectRoots` | `true` | Scan `.hermes/skills` and `.agents/skills` |
| `includeLegacyProjectRoot` | `true` | Scan `.hermes-skills` |
| `includeUserRoot` | `true` | Scan `<hermesHome>/skills` |
| `includeExternalDirs` | `true` | Scan `skills.external_dirs` |
| `includeCreateDir` | `true` | Scan `skills.create_dir` |
| `includeFlatSkills` | `true` | Discover legacy flat `<name>.md` skills |
| `readHermesConfig` | `true` | Read `skills.*` from `<hermesHome>/config.yaml` |
| `requireProjectTrust` | `false` | Only scan project roots listed in `skills.trusted_project_dirs` |
| `platformFilter` | `true` | Honor Hermes `platforms:` |
| `environmentFilter` | `true` | Honor Hermes `environments:` |
| `compatibilityNote` | `true` | Prepend the Hermes-to-DSH tool note on load |
| `watch` | `true` | Poll roots and invalidate the catalog on change |
| `watchIntervalMs` | `5000` | Poll interval (1000-60000) |
| `maxSkillBytes` | `2097152` | Maximum skill file size (4 KiB-8 MiB) |
| `maxSkills` | `2000` | Maximum visible skills returned |
| `maxDepth` | `20` | Maximum recursive directory depth |
| `diagnosticsLimit` | `200` | Maximum diagnostics retained per scan |
| `extraSkillDirs` | `[]` | Extra absolute skill roots |
| `bundledSkillDirs` | `[]` | Bundled absolute skill roots |
| `trustedProjectDirs` | `[]` | Extra trusted project roots |
| `disabledSkills` | `[]` | Additional names to hide |

### Project trust

Hermes defaults to trusting project skills only after
`hermes skills trust` records the repository in `skills.trusted_project_dirs`.
DSH already auto-discovers project `.agents/skills`, so this plugin defaults to
`requireProjectTrust: false` for parity with DSH. Set it to `true` to adopt
Hermes' stricter behavior; the plugin then reads the same trust list from
`config.yaml` and skips untrusted project roots.

## Change detection

The provider polls a compact `(path, mtime, size)` signature and invalidates
`ctx.skills` when it changes. First-party `write`/`edit` calls also invalidate
immediately through the `fs/observed` event. The next DSH model step republishes
the skill catalog.

Polling is deliberate: local bundles do not get Chokidar from the host install
tree, and recursive `fs.watch` is not portable. The cost is one metadata walk
per interval, not a body read.

## Limitations

- `metadata.hermes.requires_toolsets`, `requires_tools`,
  `fallback_for_toolsets`, and `fallback_for_tools` are preserved but **not
  enforced**. DSH tool names and Hermes toolsets do not map one-to-one.
- `required_environment_variables`, `required_credential_files`, and
  `metadata.hermes.config` are preserved as metadata. The plugin does not prompt
  for secrets, inject config values, or mount credential files.
- Hermes' path aliases (directory name and root-relative path) are not exposed
  as DSH skill names. DSH addresses skills by their declared kebab-case name.
- The plugin is read-only. It does not install, archive, curate, or edit skills.
- Only `SKILL.md` and legacy flat `.md` files are scanned. Hermes plugin-provided
  namespaced skills and hub state are not imported.
- A malformed skill is skipped with a diagnostic; it does not prevent other
  skills from loading.

## Tests

```powershell
cd dsh-hermes-skill-plugin
node --test
```

The suite covers the YAML subset parser, frontmatter mapping, platform and
environment gates, recursive discovery, duplicate resolution, config-driven
roots, the provider contract, the Settings route, and the client section. If a
Hermes installation is present, one test parses every installed `SKILL.md`
frontmatter block. When the host's `@deepseek-ai/dsh-skill` package is
discoverable, another test registers the provider with the real DSH registry.
