# Skill manager details

## Composition

The bundle has two halves:

- `index.js` registers the `skill_manage` agent tool and, when
  `ctx.connection` is mounted, four same-origin Settings routes.
- `client.js` registers the **Settings → Skills** section and calls those
  routes for list, read, save, and delete. It also renders the overview,
  the distribution charts, and the card/list views described below.

`cordis.patch.yml` inserts the Host row as `skill-manager`.

## Managed roots

The manager intentionally handles only the four filesystem roots scanned by
`dsh-skill-filesystem`. It does not import or clone that provider's discovery
logic; it reads the same two entry shapes:

```text
<root>/<name>/SKILL.md   directory bundle
<root>/<name>.md         flat skill
```

Project roots are resolved from the nearest `.git` ancestor of the calling
session cwd (tool) or the workspace field (Settings). User roots come from
`DSH_HOME`/`~/.dsh` and `DSH_AGENTS_HOME`/`~/.agents`.

## Tool contract

| Action | Required arguments | Result |
|---|---|---|
| `list` | — | workspace, roots, skill summaries, diagnostics, truncation |
| `get` | `name` | full Markdown, frontmatter, and body |
| `create` | `name`, `description`, `body` | created skill identity and path |
| `update` | `name` plus one editable field | updated skill identity |
| `patch` | `name`, `oldText`, `newText` | replacement count and updated identity |
| `delete` | `name`, `confirm: true` | removed name, root, scope, format, path |

Optional arguments are `scope`, `root`, `format`, `whenToUse`,
`modelInvocable`, `userInvocable`, `replaceAll`, and `cwd`. `patch` operates on
the body only and rejects a non-unique fragment unless `replaceAll: true`.

When a name exists in more than one root, `get`, `update`, and `delete` fail
with the competing root ids instead of guessing. `list` can be narrowed with
`scope` or `root`.

## Write safety

- Skill names must match `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
- Every generated path must remain a direct child of the selected root.
- Symlinked skill files and bundle directories are never written or deleted.
- Create checks for an existing target before writing.
- Write publication uses a same-directory temporary file and rename.
- Delete requires `confirm: true` and removes a bundle recursively only after
  checking that the bundle path has the expected direct-child layout.
- Skill content is bounded by `maxSkillBytes` before and after writes.

## Frontmatter handling

Create emits canonical YAML frontmatter with `name`, `description`, optional
`whenToUse`, and `disable-model-invocation`/`user-invocable` only when a
surface is disabled. Update preserves unrelated top-level frontmatter keys and
their order, changing only fields supplied by the caller. Body-only updates
reuse the current body.

The parser understands quoted scalars, plain scalars, and literal/folded block
scalars for the fields the manager controls. It validates the same strict
invocation spellings as the filesystem provider (`true/false`, `yes/no`,
`on/off`, `1/0`).

## Settings routes

| Route | Method | Purpose |
|---|---|---|
| `/api/skill-manager.status` | GET | List skills for `?cwd=` and optional `?scope=`. |
| `/api/skill-manager.get` | GET | Read one skill by `name`, optional `root`, and `cwd`. |
| `/api/skill-manager.save` | POST | Create (`action: create`) or update (`action: update`). |
| `/api/skill-manager.delete` | POST | Delete with `confirm: true`. |

All routes are same-origin and authenticated by the DSH browser connection.
They return `cache-control: no-store`, cap incoming JSON at 2 MiB, and return a
plain `{ error }` payload for rejected operations.

## Settings visuals

The client keeps every figure local: nothing extra is requested from the Host.
One loaded listing feeds the overview, the charts, the cards, and the rows, so
a filter can never make the summary disagree with the list.

- Tiles: total skills, valid, invalid, model-invocable, user-invocable, and
  summed `bytes` (the listing already reports it per entry).
- Charts: stacked bars by root, invocation policy (`model + user`, `model
  only`, `user only`, not invocable), and format (`bundle`, `flat`). Bars are
  proportional to counts and each segment carries a `title` tooltip.
- Cards: grouped by root in a fixed order, showing the description clamped to
  three lines, size, and last update; the whole card is a keyboard-reachable
  button that opens the editor or arms deletion for an invalid entry.
- Rows: the compact list view with the full path.
- Duplicate names: a skill name found in more than one root is flagged in both
  views, because reading or writing it needs an explicit `root`.
- Preferences: workspace, view, and sort persist in `localStorage` under
  `dsh.skillManager.*`; they are UI-only and never sent to the Host.

All styling uses `--dsw-alias-*` theme tokens plus a scoped `<style>` element,
so the page follows light and dark themes and narrow columns.

## Limitations

- Only the four default local roots are managed; custom and bundled providers
  are read-only from this plugin.
- Invalid skills are shown but must be repaired outside the manager before the
  editor can update them.
- A running model step keeps its existing skill catalog until the filesystem
  provider's watcher invalidates it and the next step republishes.
- There is no rename operation; create the new skill and delete the old one.
- Settings uses a workspace path field because a Settings section is not tied
  to one live session.
- The overview counts the whole loaded listing; a truncated listing is marked
  by the existing incomplete notice and its totals cover only what was read.