/**
 * Recursive Hermes skill discovery.
 *
 * Hermes stores skills as `<root>/<category>/<skill>/SKILL.md`, not only as
 * direct children, and it prunes support directories such as `references/`
 * and `scripts/` once a directory is itself a skill bundle. This scanner
 * mirrors that layout and resolves same-name candidates with Hermes' tier
 * rules while returning only kebab-case names DSH can address.
 *
 * @module @local/dsh-hermes-skill/lib/discovery
 */

import { createHash } from 'node:crypto'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { stringList } from './config.js'
import {
  HermesSkillError,
  matchesEnvironment,
  matchesPlatform,
  parseHermesSkill,
} from './frontmatter.js'

/** Directories Hermes never scans for skills. */
export const EXCLUDED_DIRS = new Set([
  '.git',
  '.github',
  '.hub',
  '.archive',
  '.curator_backups',
  '.locks',
  '.hermes-dist',
  '.venv',
  'venv',
  'node_modules',
  'site-packages',
  '__pycache__',
  '.tox',
  '.nox',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
])

/** Progressive-disclosure directories that belong to an enclosing skill. */
export const SUPPORT_DIRS = new Set(['references', 'templates', 'assets', 'scripts'])

const ESSENTIAL_SKILLS = new Set(['hermes-agent'])

/** Documentation Markdown that sits beside skills and is never a flat skill. */
const NON_SKILL_MARKDOWN = new Set(['DESCRIPTION.MD', 'README.MD', 'INDEX.MD', 'CLAUDE.MD', 'AGENTS.MD'])

/**
 * Scan every resolved root and return entries plus diagnostics.
 * @param {ReturnType<import('./config.js').normalizeConfig>} config
 * @param {Awaited<ReturnType<import('./config.js').resolveHermesRoots>>} resolved
 * @param {{ signal?: AbortSignal, platform?: string, environment?: Record<string, string | undefined> }} [options]
 */
export async function scanHermesSkills(config, resolved, options = {}) {
  const entries = []
  const diagnostics = []
  const signature = new Map()
  let complete = true
  let suppressedDiagnostics = 0

  const pushDiagnostic = (diagnostic) => {
    if (diagnostics.length < config.diagnosticsLimit) diagnostics.push(diagnostic)
    else suppressedDiagnostics += 1
  }

  const platform = options.platform ?? process.platform
  const environment = options.environment ?? process.env
  const disabled = new Set([
    ...config.disabledSkills,
    ...stringList(resolved.skillsConfig.disabled),
  ])
  for (const name of ESSENTIAL_SKILLS) disabled.delete(name)
  const platformNames = new Set([
    environment.HERMES_SESSION_PLATFORM,
    environment.HERMES_PLATFORM,
    hermesPlatformName(platform),
    platform,
  ].filter(Boolean))
  const platformDisabled = resolved.skillsConfig.platform_disabled
  if (platformDisabled !== null && typeof platformDisabled === 'object' && !Array.isArray(platformDisabled)) {
    for (const name of platformNames) {
      for (const skillName of stringList(platformDisabled[name])) disabled.add(skillName)
    }
  }

  if (resolved.configError) {
    pushDiagnostic({
      severity: 'warning', code: 'config-error', path: resolved.configPath,
      message: resolved.configError,
    })
  }

  for (const root of resolved.roots) {
    if (options.signal?.aborted) options.signal.throwIfAborted()
    const result = await scanRoot(root, config, {
      signal: options.signal,
      platform,
      environment,
      disabled,
      pushDiagnostic,
    })
    entries.push(...result.entries)
    if (!result.complete) complete = false
    for (const [key, value] of result.signature) signature.set(key, value)
  }

  resolveVisibility(entries, pushDiagnostic)
  const truncated = applySkillLimit(entries, config.maxSkills, pushDiagnostic)

  entries.sort((left, right) => left.relativePath.localeCompare(right.relativePath))
  const visible = entries.filter(entry => entry.visible)
  const counts = {
    discovered: entries.length,
    visible: visible.length,
    hidden: entries.filter(entry => entry.valid && !entry.visible).length,
    invalid: entries.filter(entry => !entry.valid).length,
    ambiguous: entries.filter(entry => entry.hiddenReason === 'ambiguous').length,
  }

  return { entries, diagnostics, complete, signature, counts, truncated, suppressedDiagnostics }
}

/**
 * Scan a single root. Missing roots and missing directories are valid empty
 * observations; unexpected read failures make the observation incomplete.
 */
async function scanRoot(root, config, context) {
  const entries = []
  const signature = new Map()
  let complete = true
  const visited = new Set()

  const recordDiagnostic = (diagnostic) => context.pushDiagnostic({
    root: root.id,
    rootLabel: root.label,
    ...diagnostic,
  })

  if (!root.exists) return { entries, complete, signature }

  let rootReal
  try {
    rootReal = await realpath(root.path)
  } catch (error) {
    if (!isAbsent(error)) {
      recordDiagnostic({ severity: 'error', code: 'unreadable-root', path: root.path, message: errorMessage(error) })
      complete = false
    }
    return { entries, complete, signature }
  }
  visited.add(rootReal)

  const walk = async (directory, depth) => {
    if (context.signal?.aborted) context.signal.throwIfAborted()
    let dirents
    try {
      dirents = await readdir(directory, { withFileTypes: true, encoding: 'utf8' })
    } catch (error) {
      if (isAbsent(error)) return
      recordDiagnostic({ severity: 'error', code: 'unreadable-directory', path: directory, message: errorMessage(error) })
      complete = false
      return
    }

    const hasSkillMd = dirents.some(entry => entry.name === 'SKILL.md' && !entry.isDirectory())
    dirents.sort((left, right) => left.name.localeCompare(right.name))

    for (const dirent of dirents) {
      if (context.signal?.aborted) context.signal.throwIfAborted()
      const path = join(directory, dirent.name)
      let kind = dirent.isDirectory() ? 'directory' : dirent.isFile() ? 'file' : undefined
      if (dirent.isSymbolicLink()) {
        try {
          const info = await stat(path)
          kind = info.isDirectory() ? 'directory' : info.isFile() ? 'file' : undefined
        } catch (error) {
          recordDiagnostic({ severity: 'warning', code: 'unreadable-symlink', path, message: errorMessage(error) })
          continue
        }
      }

      if (kind === 'directory') {
        if (EXCLUDED_DIRS.has(dirent.name)) continue
        if (hasSkillMd && SUPPORT_DIRS.has(dirent.name)) continue
        if (depth + 1 > config.maxDepth) {
          recordDiagnostic({ severity: 'warning', code: 'depth-limit', path, message: `directory deeper than maxDepth ${config.maxDepth}` })
          continue
        }
        let real
        try {
          real = await realpath(path)
        } catch (error) {
          if (!isAbsent(error)) {
            recordDiagnostic({ severity: 'warning', code: 'unreadable-directory', path, message: errorMessage(error) })
            complete = false
          }
          continue
        }
        if (visited.has(real)) continue
        visited.add(real)
        await walk(path, depth + 1)
        continue
      }

      if (kind !== 'file') continue
      const isBundle = dirent.name === 'SKILL.md'
      const isFlat = !isBundle && !hasSkillMd && config.includeFlatSkills && /\.md$/i.test(dirent.name)
        && !NON_SKILL_MARKDOWN.has(dirent.name.toUpperCase())
      if (!isBundle && !isFlat) continue

      let info
      try {
        info = await stat(path)
      } catch (error) {
        if (!isAbsent(error)) {
          recordDiagnostic({ severity: 'warning', code: 'unreadable-file', path, message: errorMessage(error) })
          complete = false
        }
        continue
      }
      const relativePath = relative(root.path, path).split(sep).join('/')
      signature.set(`${root.id}:${relativePath}`, `${info.mtimeMs}:${info.size}`)

      if (info.size > config.maxSkillBytes) {
        entries.push(invalidEntry(root, path, relativePath, isBundle ? 'bundle' : 'flat', info, {
          code: 'file-too-large',
          message: `skill file is ${info.size} bytes, above maxSkillBytes ${config.maxSkillBytes}`,
        }))
        recordDiagnostic({ severity: 'warning', code: 'file-too-large', path, name: undefined, message: `skill file is ${info.size} bytes, above maxSkillBytes ${config.maxSkillBytes}` })
        continue
      }

      let raw
      try {
        context.signal?.throwIfAborted()
        raw = await readFile(path, { encoding: 'utf8', signal: context.signal })
      } catch (error) {
        if (!isAbsent(error)) {
          recordDiagnostic({ severity: 'warning', code: 'unreadable-file', path, message: errorMessage(error) })
          complete = false
        }
        continue
      }

      const digest = createHash('sha256').update(raw).digest('hex')
      const directoryPath = isBundle ? directory : dirname(path)
      let parsed
      try {
        parsed = parseHermesSkill(raw, {
          format: isBundle ? 'bundle' : 'flat',
          filePath: path,
          directory: directoryPath,
          rootPath: root.path,
          relativePath,
        })
      } catch (error) {
        if (isFlat && error instanceof HermesSkillError && error.code === 'missing-frontmatter') continue
        const code = error instanceof HermesSkillError ? error.code : 'invalid-skill'
        const message = errorMessage(error)
        entries.push(invalidEntry(root, path, relativePath, isBundle ? 'bundle' : 'flat', info, { code, message }))
        recordDiagnostic({ severity: 'warning', code, path, message })
        continue
      }

      const entry = {
        valid: true,
        visible: false,
        hiddenReason: null,
        name: parsed.name,
        description: parsed.description,
        category: parsed.category,
        path,
        directory: directoryPath,
        relativePath,
        rootId: root.id,
        rootLabel: root.label,
        rootPath: root.path,
        source: root.source,
        rank: root.rank,
        tier: root.tier,
        format: isBundle ? 'bundle' : 'flat',
        bytes: info.size,
        updatedAt: info.mtime.toISOString(),
        digest,
        tags: parsed.tags,
        platforms: parsed.platforms,
        environments: parsed.environments,
        invocation: parsed.invocation,
        whenToUse: parsed.whenToUse,
        metadata: parsed.metadata,
        frontmatter: parsed.frontmatter,
        body: parsed.body,
        candidate: undefined,
      }

      if (config.platformFilter && !matchesPlatform(parsed.platforms, context.platform)) {
        entry.hiddenReason = 'platform'
        recordDiagnostic({ severity: 'info', code: 'platform-mismatch', path, name: entry.name, message: `platforms ${JSON.stringify(parsed.platforms)} do not match ${context.platform}` })
      } else if (config.environmentFilter && !matchesEnvironment(parsed.environments, context.environment)) {
        entry.hiddenReason = 'environment'
        recordDiagnostic({ severity: 'info', code: 'environment-mismatch', path, name: entry.name, message: `environments ${JSON.stringify(parsed.environments)} are not active` })
      } else if (context.disabled.has(parsed.name)) {
        entry.hiddenReason = 'disabled'
        recordDiagnostic({ severity: 'info', code: 'disabled-skill', path, name: entry.name, message: 'disabled by Hermes skills.disabled or plugin configuration' })
      } else {
        entry.candidate = {
          name: parsed.name,
          description: parsed.description,
          ...(parsed.whenToUse === undefined ? {} : { whenToUse: parsed.whenToUse }),
          invocation: parsed.invocation,
          source: root.source,
          provider: config.providerName,
          rank: root.rank,
          locator: {
            path,
            directory: directoryPath,
            rootPath: root.path,
            rootId: root.id,
            format: isBundle ? 'bundle' : 'flat',
            relativePath,
            tier: root.tier,
            digest,
          },
          resourceBase: { kind: 'directory', path: directoryPath },
          path,
          metadata: parsed.metadata,
        }
      }
      entries.push(entry)
    }
  }

  await walk(root.path, 0)
  return { entries, complete, signature }
}

function hermesPlatformName(platform) {
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'macos'
  return platform
}

function skillCategory(relativePath, format) {
  const value = format === 'bundle' ? dirname(dirname(relativePath)) : dirname(relativePath)
  return value === '.' || value === '' ? '' : value.split(sep).join('/')
}

function invalidEntry(root, path, relativePath, format, info, error) {
  return {
    valid: false,
    visible: false,
    hiddenReason: 'invalid',
    name: undefined,
    description: '',
    category: skillCategory(relativePath, format),
    path,
    directory: format === 'bundle' ? dirname(path) : dirname(path),
    relativePath,
    rootId: root.id,
    rootLabel: root.label,
    rootPath: root.path,
    source: root.source,
    rank: root.rank,
    tier: root.tier,
    format,
    bytes: info.size,
    updatedAt: info.mtime.toISOString(),
    digest: undefined,
    tags: [],
    platforms: [],
    environments: [],
    invocation: { modelInvocable: true, userInvocable: true },
    metadata: undefined,
    frontmatter: undefined,
    body: undefined,
    candidate: undefined,
    error,
  }
}

/** Resolve same-name candidates with Hermes' tier and identical-copy rules. */
function resolveVisibility(entries, pushDiagnostic) {
  const groups = new Map()
  for (const entry of entries) {
    if (!entry.valid || entry.hiddenReason !== null) continue
    const group = groups.get(entry.name) ?? []
    group.push(entry)
    groups.set(entry.name, group)
  }

  for (const [name, group] of groups) {
    group.sort(compareCandidates)
    const bestTier = group[0].tier
    const contenders = group.filter(entry => entry.tier === bestTier)
    let winner
    if (contenders.length === 1) {
      winner = contenders[0]
    } else {
      const sameRoot = contenders.every(entry => entry.rootId === contenders[0].rootId)
      const sameDigest = contenders.every(entry => entry.digest === contenders[0].digest)
      if (sameRoot && sameDigest) winner = contenders[0]
    }

    if (winner === undefined) {
      for (const entry of contenders) entry.hiddenReason = 'ambiguous'
      for (const entry of group) if (entry.tier !== bestTier) entry.hiddenReason = 'shadowed'
      pushDiagnostic({
        severity: 'warning',
        code: 'ambiguous-name',
        name,
        path: contenders.map(entry => entry.path).join(', '),
        message: `multiple different Hermes skills declare the name "${name}"; none is exposed until the duplicate is resolved`,
      })
      continue
    }

    winner.visible = true
    for (const entry of group) if (entry !== winner) entry.hiddenReason = 'shadowed'
    if (group.length > 1) {
      pushDiagnostic({
        severity: 'info',
        code: 'shadowed-skill',
        name,
        path: winner.path,
        message: `higher-precedence skill shadows ${group.length - 1} same-name copy/copies`,
      })
    }
  }
}

function compareCandidates(left, right) {
  if (left.tier !== right.tier) return left.tier - right.tier
  if (left.rank !== right.rank) return left.rank - right.rank
  const leftFormat = left.format === 'bundle' ? 0 : 1
  const rightFormat = right.format === 'bundle' ? 0 : 1
  if (leftFormat !== rightFormat) return leftFormat - rightFormat
  return left.relativePath.localeCompare(right.relativePath)
}

function applySkillLimit(entries, maxSkills, pushDiagnostic) {
  const visible = entries.filter(entry => entry.visible).sort((left, right) => left.name.localeCompare(right.name))
  if (visible.length <= maxSkills) return false
  for (const entry of visible.slice(maxSkills)) {
    entry.visible = false
    entry.hiddenReason = 'truncated'
  }
  pushDiagnostic({
    severity: 'warning',
    code: 'skill-limit',
    message: `skill list truncated at maxSkills ${maxSkills}; ${visible.length - maxSkills} visible skill(s) omitted`,
  })
  return true
}

/**
 * Inspect roots and skills for the Settings page. This is also the canonical
 * read-only view used by tests and diagnostics.
 * @param {ReturnType<import('./config.js').normalizeConfig>} config
 * @param {{ cwd?: string, signal?: AbortSignal, platform?: string, environment?: Record<string, string | undefined> }} [options]
 */
export async function inspectHermesSkills(config, options = {}) {
  const { resolveHermesRoots } = await import('./config.js')
  const resolved = await resolveHermesRoots(config, options)
  const scan = await scanHermesSkills(config, resolved, options)
  const diagnostics = [...scan.diagnostics]
  if (config.requireProjectTrust && !resolved.projectTrusted) {
    diagnostics.unshift({
      severity: 'warning',
      code: 'untrusted-project',
      path: resolved.projectRoot,
      message: 'project roots were skipped because the project is not in Hermes skills.trusted_project_dirs',
    })
  }
  return {
    cwd: resolved.cwd,
    projectRoot: resolved.projectRoot,
    hermesHome: resolved.hermesHome,
    configPath: resolved.configPath,
    configExists: resolved.configExists,
    configError: resolved.configError,
    projectTrusted: resolved.projectTrusted,
    roots: resolved.roots.map(root => ({
      ...root,
      skillCount: scan.entries.filter(entry => entry.rootId === root.id).length,
      visibleCount: scan.entries.filter(entry => entry.rootId === root.id && entry.visible).length,
    })),
    skills: scan.entries.map(publicEntry),
    diagnostics,
    counts: scan.counts,
    truncated: scan.truncated,
    complete: scan.complete,
  }
}

function publicEntry(entry) {
  return {
    name: entry.name,
    description: entry.description,
    category: entry.category,
    path: entry.path,
    directory: entry.directory,
    relativePath: entry.relativePath,
    rootId: entry.rootId,
    rootLabel: entry.rootLabel,
    source: entry.source,
    format: entry.format,
    bytes: entry.bytes,
    updatedAt: entry.updatedAt,
    tags: entry.tags,
    platforms: entry.platforms,
    environments: entry.environments,
    invocation: entry.invocation,
    whenToUse: entry.whenToUse,
    valid: entry.valid,
    visible: entry.visible,
    hiddenReason: entry.hiddenReason,
    error: entry.error,
  }
}

function isAbsent(error) {
  return error !== null && typeof error === 'object' && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
