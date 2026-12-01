# Skill manager

Adds **Skills** to DSH **Settings** and a `skill_manage` tool for the agent.
Both surfaces edit the same local skill files: directory bundles
(`<name>/SKILL.md`) and flat `<name>.md` entries under project and user roots.

## What it manages

| Root id | Scope | Path |
|---|---|---|
| `project-dsh` | project | `<projectRoot>/.dsh/skills` |
| `project-agents` | project | `<projectRoot>/.agents/skills` |
| `user-dsh` | user | `$DSH_HOME/skills` or `~/.dsh/skills` |
| `user-agents` | user | `$DSH_AGENTS_HOME/skills` or `~/.agents/skills` |

The project root is the nearest ancestor containing `.git`. The Settings page
accepts an explicit workspace path; the tool defaults to the calling session's
cwd. Reads display invalid entries so they can be repaired in a file editor,
but writes only accept valid skills.

## Settings page

**Settings → Skills** is the visual surface for the same files:

| Area | Content |
|---|---|
| Overview | Totals for skills, valid/invalid, model- and user-invocable, combined size |
| Charts | Stacked distribution by root, by invocation policy, and by format |
| Cards | One card per skill grouped by root: description, scope, format, invocation, size, last update |
| List | Compact rows with scope, format, invocation, path, and duplicate-name marker |
| Toolbar | Search, scope filter with counts, sort by name/update/size, card/list switch |

The overview is computed client-side from the loaded listing, so it always
matches the rows below; the scope, search, and sort controls only narrow the
listing and never change the totals. Card or list, sort order, and the
workspace path are remembered in local storage. Invalid skills are highlighted
and can only be deleted here; repair the file to edit it.

## Agent tool

`skill_manage` accepts `action: list | get | create | update | patch | delete`.

- **list** returns summary fields, root, scope, validity, invocation policy,
  path, and diagnostics.
- **get** reads the current Markdown, frontmatter, and body.
- **create** writes a new bundle or flat skill; `description` and `body` are
  required.
- **update** changes description, `whenToUse`, body, or invocation flags while
  preserving unrelated frontmatter keys.
- **patch** replaces one exact literal body fragment, or every fragment with
  `replaceAll: true`; ambiguous matches are rejected.
- **delete** permanently removes the entry (and all bundle resources) only
  when `confirm: true` is supplied.

Use `root` when a name exists in multiple roots. Writes are constrained to
direct children of the four roots above; names must be kebab-case and path
traversal or symlink entries are rejected.

## Refresh behavior

The plugin writes files through the host filesystem. The mounted
`@deepseek-ai/dsh-skill-filesystem` provider watches these roots, so the agent
catalog refreshes on the next model step. A body-only edit does not change the
catalog summary and is visible the next time the skill is loaded.

## Install

Install this directory as a local DSH bundle from **Plugins → Add plugin**.
The bundle requires `@deepseek-ai/dsh-skill` and
`@deepseek-ai/dsh-skill-filesystem` to expose the files to sessions and
`ctx.connection` for the Settings page. The agent tool remains registered in a
headless host.

## Configuration

All fields are optional:

| Field | Default | Meaning |
|---|---|---|
| `projectRoot` | session cwd | Fixed project root instead of resolving the session cwd. |
| `dshHome` | `$DSH_HOME` / `~/.dsh` | User DSH root; its `skills` child is managed. |
| `agentsHome` | `$DSH_AGENTS_HOME` / `~/.agents` | Shared agent root; its `skills` child is managed. |
| `maxSkillBytes` | `1048576` | Maximum size of one skill file (4 KiB–8 MiB). |
| `maxSkills` | `500` | Maximum entries returned by `list`. |
| `defaultScope` | `project` | Scope used by create/update/delete when omitted. |

Invalid fields reject plugin activation rather than being silently ignored.