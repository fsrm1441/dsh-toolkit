# Hermes skill import details

## Composition

The bundle has two halves:

- `index.js` registers a read-only `ctx.skills` provider and, when
  `ctx.connection` is mounted, one Settings route.
- `client.js` registers **Settings -> Hermes skills** and renders the
  inventory returned by `GET /api/hermes-skill.status`.

`cordis.patch.yml` inserts the Host row as `hermes-skill`.

## Source map

| File | Role |
|---|---|
| `index.js` | Plugin entry, provider, compatibility note, status route |
| `lib/yaml.js` | Small YAML subset parser used because local bundles cannot import the host's YAML package |
| `lib/frontmatter.js` | Hermes frontmatter extraction, DSH projection, platform/environment gates |
| `lib/config.js` | Config validation, Hermes home resolution, `config.yaml` `skills:` subtree, root list |
| `lib/discovery.js` | Recursive scan, support-directory pruning, diagnostics, duplicate resolution |
| `lib/watch.js` | Polling signature and `fs/observed` invalidation |
| `client.js` | Read-only Settings inventory |

## Why a custom provider

`@deepseek-ai/dsh-skill-filesystem` supports two shapes only:

```text
<root>/<name>/SKILL.md
<root>/<name>.md
```

Hermes uses:

```text
<root>/<category>/<skill>/SKILL.md
<root>/<category>/<skill>/references/...
<root>/<category>/<skill>/scripts/...
<root>/<category>/DESCRIPTION.md
```

It also uses `metadata.hermes.*`, `platforms:`, `environments:`, and a
different duplicate-resolution policy. A provider is the right seam: the
registry still owns merging, validation, invocation policy, and loading.

## Provider contract

`list(options)`:

1. Resolve roots for `options.cwd`.
2. Recursively scan each root for `SKILL.md` and legacy flat `.md` files.
3. Parse frontmatter and project it into a `SkillCandidate`.
4. Apply platform, environment, and disabled gates.
5. Resolve same-name candidates by tier and identical-copy rules.
6. Return candidates sorted by name, or `{ candidates, complete: false }` if a
   root could not be read completely.
7. Attach the polling watcher to the current root list.

`get(candidate, options)`:

1. Re-read the candidate's file (bodies are never cached).
2. Re-parse and validate the current frontmatter.
3. Return a `SkillDefinition` with `resourceBase` set to the skill directory.
4. Prepend the compatibility note unless disabled.
5. Return `undefined` if the file disappeared, grew beyond `maxSkillBytes`, or
   no longer parses.

The registry re-checks that the loaded name matches the selected candidate; a
rename invalidates its catalog automatically.

## Discovery

- Excluded directories mirror Hermes: `.git`, `.github`, `.hub`, `.archive`,
  `.curator_backups`, `.locks`, `.hermes-dist`, dependency and cache roots.
- Once a directory contains `SKILL.md`, its `references/`, `templates/`,
  `assets/`, and `scripts/` subdirectories are pruned.
- `DESCRIPTION.md`, `README.md`, `INDEX.md`, `CLAUDE.md`, and `AGENTS.md` are
  never treated as flat skills.
- Flat `.md` files without frontmatter are ignored silently; a flat file with
  frontmatter but an invalid name is reported.
- Symlinked directories and files are followed, with realpath cycle detection.
- Missing roots are valid empty observations. Non-absence read failures mark the
  observation incomplete so the registry can keep its last-good catalog.

## Duplicate resolution

Candidates are grouped by declared name and sorted by:

1. tier: project `0`, user `1`, create_dir `2`, external `3`, extra `4`,
   bundled `5`;
2. root rank inside the tier;
3. `SKILL.md` before a flat `.md`;
4. relative path.

A single best-tier candidate wins. Multiple best-tier candidates win only when
they are the same root and byte-identical; otherwise every contender is marked
`ambiguous` and none is exposed. Lower tiers are marked `shadowed`. Both cases
produce diagnostics visible in Settings.

This intentionally differs from Hermes' path aliases: DSH names must be
kebab-case, so an ambiguous skill cannot be addressed as `category/name`.

## YAML parser

The host does not expose `yaml` to a local bundle's module graph. Rather than
vendor a full parser or resolve the host's private `node_modules`, `lib/yaml.js`
implements the subset Hermes uses:

- indentation mappings and sequences;
- nested maps and lists of maps;
- flow lists and flow maps;
- single/double quoted scalars and common escapes;
- plain, literal (`|`), and folded (`>`) scalars with chomping;
- comments, booleans, null, integers, and floats.

It rejects anchors, aliases, multi-document streams, and unsupported tags
instead of silently producing wrong values. It matches PyYAML on the installed
Hermes corpus used by the tests.

## Settings route

| Route | Method | Purpose |
|---|---|---|
| `/api/hermes-skill.status` | GET | Read-only inventory for `?cwd=` |

The response contains `roots`, `skills`, `diagnostics`, `counts`, `truncated`,
`complete`, and the resolved `hermesHome`/`projectRoot`/`configPath`. It never
returns file bodies.

## `config.yaml` handling

Only the top-level `skills:` subtree is parsed. The reader extracts that block
and feeds it to the same YAML subset parser, so unrelated Hermes configuration
cannot break skill discovery. Recognized keys:

- `disabled`;
- `platform_disabled.<platform>`;
- `external_dirs`;
- `create_dir`;
- `trusted_project_dirs`.

Paths are expanded for `~`, `$VAR`, `${VAR}`, and `%VAR%`, then resolved
relative to `HERMES_HOME` unless absolute.

## Watching

A local bundle cannot depend on the host's Chokidar install. The watcher
computes a `(path, mtime, size)` signature over all roots plus `config.yaml` at
`watchIntervalMs`, and calls the provider registration's `invalidate()` once
per changed batch. `fs/observed` write/edit hints invalidate immediately.

The first poll establishes a baseline without invalidating, so startup does not
append a duplicate catalog. Poll failures are logged and retried on the next
interval.

## Security posture

- Read-only: no `writeFile`, `mkdir`, `rm`, or rename against Hermes roots.
- Paths are resolved from configured roots; the status route accepts only a
  workspace path, not an arbitrary file path.
- File reads are bounded by `maxSkillBytes`.
- Project roots are opt-in for trust via `requireProjectTrust`; the default
  favors DSH's existing project-skill behavior.
- Skill bodies are model input. Installing this plugin is a decision to trust
  the Hermes skill authors in the scanned roots.
