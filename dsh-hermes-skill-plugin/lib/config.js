/**
 * Configuration, path and root resolution for the Hermes skill provider.
 *
 * @module @local/dsh-hermes-skill/lib/config
 */

import { access, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { parseYaml } from './yaml.js'

export const DEFAULT_PROVIDER_NAME = 'hermes'
export const DEFAULT_WATCH_INTERVAL_MS = 5_000
export const DEFAULT_MAX_SKILL_BYTES = 2 * 1024 * 1024
export const DEFAULT_MAX_SKILLS = 2_000
export const DEFAULT_MAX_DEPTH = 20
export const DEFAULT_DIAGNOSTICS_LIMIT = 200

const ROOT_RANKS = {
  project: 120,
  projectAgents: 130,
  projectLegacy: 140,
  user: 420,
  createDir: 430,
  external: 440,
  extra: 450,
  bundled: 610,
}

const PROVIDER_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Validate and default plugin configuration. Invalid values throw so a bad
 * profile patch fails activation instead of silently scanning the wrong tree.
 * @param {Record<string, unknown>} raw
 */
export function normalizeConfig(raw = {}) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const providerName = stringField(input.providerName, DEFAULT_PROVIDER_NAME, 'providerName')
  if (!PROVIDER_NAME_PATTERN.test(providerName)) {
    throw new Error(`providerName must be kebab-case (${PROVIDER_NAME_PATTERN}), got ${JSON.stringify(providerName)}`)
  }
  if (providerName === 'runtime') throw new Error('providerName "runtime" is reserved by the skill registry')

  return {
    providerName,
    projectRoot: optionalAbsolutePath(input.projectRoot, 'projectRoot'),
    hermesHome: optionalAbsolutePath(input.hermesHome, 'hermesHome'),
    includeProjectRoots: booleanField(input.includeProjectRoots, true, 'includeProjectRoots'),
    includeUserRoot: booleanField(input.includeUserRoot, true, 'includeUserRoot'),
    includeLegacyProjectRoot: booleanField(input.includeLegacyProjectRoot, true, 'includeLegacyProjectRoot'),
    includeExternalDirs: booleanField(input.includeExternalDirs, true, 'includeExternalDirs'),
    includeCreateDir: booleanField(input.includeCreateDir, true, 'includeCreateDir'),
    includeFlatSkills: booleanField(input.includeFlatSkills, true, 'includeFlatSkills'),
    readHermesConfig: booleanField(input.readHermesConfig, true, 'readHermesConfig'),
    watch: booleanField(input.watch, true, 'watch'),
    platformFilter: booleanField(input.platformFilter, true, 'platformFilter'),
    environmentFilter: booleanField(input.environmentFilter, true, 'environmentFilter'),
    requireProjectTrust: booleanField(input.requireProjectTrust, false, 'requireProjectTrust'),
    compatibilityNote: booleanField(input.compatibilityNote, true, 'compatibilityNote'),
    watchIntervalMs: boundedInteger(input.watchIntervalMs, DEFAULT_WATCH_INTERVAL_MS, 1_000, 60_000, 'watchIntervalMs'),
    maxSkillBytes: boundedInteger(input.maxSkillBytes, DEFAULT_MAX_SKILL_BYTES, 4 * 1024, 8 * 1024 * 1024, 'maxSkillBytes'),
    maxSkills: boundedInteger(input.maxSkills, DEFAULT_MAX_SKILLS, 1, 10_000, 'maxSkills'),
    maxDepth: boundedInteger(input.maxDepth, DEFAULT_MAX_DEPTH, 1, 64, 'maxDepth'),
    diagnosticsLimit: boundedInteger(input.diagnosticsLimit, DEFAULT_DIAGNOSTICS_LIMIT, 10, 2_000, 'diagnosticsLimit'),
    extraSkillDirs: absolutePathList(input.extraSkillDirs, 'extraSkillDirs'),
    bundledSkillDirs: absolutePathList(input.bundledSkillDirs, 'bundledSkillDirs'),
    trustedProjectDirs: absolutePathList(input.trustedProjectDirs, 'trustedProjectDirs'),
    disabledSkills: stringList(input.disabledSkills),
  }
}

/** Resolve the Hermes home: explicit config, HERMES_HOME, platform default. */
export function defaultHermesHome(configured) {
  if (configured !== undefined) return resolve(configured)
  const fromEnvironment = process.env.HERMES_HOME?.trim()
  if (fromEnvironment) return expandPath(fromEnvironment)
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim() || join(homedir(), 'AppData', 'Local')
    return resolve(localAppData, 'hermes')
  }
  return resolve(homedir(), '.hermes')
}

/** Expand ~, $VAR, ${VAR} and %VAR% against the host environment. */
export function expandPath(value) {
  let expanded = String(value).trim()
  if (expanded === '~') expanded = homedir()
  else if (expanded.startsWith('~/') || expanded.startsWith('~\\')) expanded = join(homedir(), expanded.slice(2))
  expanded = expandEnvironment(expanded)
  return resolve(expanded)
}

/** Resolve a Hermes config path entry relative to HERMES_HOME. */
export function resolveHermesPath(value, hermesHome) {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const trimmed = value.trim()
  if (trimmed === '~' || trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return expandPath(trimmed)
  }
  const expanded = expandEnvironment(trimmed)
  return isAbsolute(expanded) ? resolve(expanded) : resolve(hermesHome, expanded)
}

function expandEnvironment(value) {
  return String(value)
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name) => process.env[name] ?? '')
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (_, name) => process.env[name] ?? '')
    .replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (_, name) => process.env[name] ?? '')
}

/** Find the nearest ancestor containing `.git`, falling back to the cwd. */
export async function findProjectRoot(cwd) {
  let current = resolve(cwd)
  for (let depth = 0; depth < 100; depth += 1) {
    try {
      await access(join(current, '.git'))
      return current
    } catch {}
    const parent = dirname(current)
    if (parent === current) return resolve(cwd)
    current = parent
  }
  return resolve(cwd)
}

/**
 * Read the `skills:` subtree of `<hermesHome>/config.yaml` without requiring
 * a full YAML parser for the rest of the Hermes configuration.
 * @param {string} hermesHome
 * @param {AbortSignal} [signal]
 */
export async function readHermesConfig(hermesHome, signal) {
  const path = join(hermesHome, 'config.yaml')
  let raw
  try {
    signal?.throwIfAborted()
    raw = await readFile(path, { encoding: 'utf8', signal })
  } catch (error) {
    if (isAbsent(error)) return { path, exists: false, skills: {}, error: undefined }
    signal?.throwIfAborted()
    return { path, exists: false, skills: {}, error: errorMessage(error) }
  }

  try {
    const block = extractSkillsBlock(raw)
    if (block === undefined) return { path, exists: true, skills: {}, error: undefined }
    const parsed = parseYaml(block)
    const skills = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed.skills
      : undefined
    return {
      path,
      exists: true,
      skills: skills !== null && typeof skills === 'object' && !Array.isArray(skills) ? skills : {},
      error: undefined,
    }
  } catch (error) {
    return { path, exists: true, skills: {}, error: `could not parse skills config: ${errorMessage(error)}` }
  }
}

/**
 * Resolve every Hermes skill root for one workspace.
 * @param {ReturnType<typeof normalizeConfig>} config
 * @param {{ cwd?: string, signal?: AbortSignal, platform?: string }} [options]
 */
export async function resolveHermesRoots(config, options = {}) {
  const cwd = typeof options.cwd === 'string' && options.cwd.trim() !== ''
    ? resolve(options.cwd)
    : (config.projectRoot ?? process.cwd())
  const projectRoot = config.projectRoot ?? await findProjectRoot(cwd)
  const hermesHome = defaultHermesHome(config.hermesHome)
  const configFile = config.readHermesConfig
    ? await readHermesConfig(hermesHome, options.signal)
    : { path: join(hermesHome, 'config.yaml'), exists: false, skills: {}, error: undefined }
  const skillsConfig = recordValue(configFile.skills)

  const trustedProjectDirs = new Set([
    ...config.trustedProjectDirs.map(path => resolve(path)),
    ...stringList(skillsConfig.trusted_project_dirs).map(path => resolveHermesPath(path, hermesHome)).filter(Boolean),
  ])
  let projectTrusted = trustedProjectDirs.has(resolve(projectRoot))
  if (!config.requireProjectTrust) projectTrusted = true

  const roots = []
  const addRoot = async (definition) => {
    const path = resolve(definition.path)
    if (roots.some(root => root.path === path)) return
    let exists = false
    let error
    try {
      exists = (await stat(path)).isDirectory()
    } catch (cause) {
      if (!isAbsent(cause)) error = errorMessage(cause)
    }
    roots.push({ ...definition, path, exists, ...(error === undefined ? {} : { error }) })
  }

  if (config.includeProjectRoots && projectTrusted) {
    await addRoot({
      id: 'project-hermes', label: 'Project .hermes/skills', scope: 'project', path: join(projectRoot, '.hermes', 'skills'),
      source: 'hermes-project', rank: ROOT_RANKS.project, tier: 0,
    })
    await addRoot({
      id: 'project-agents-hermes', label: 'Project .agents/skills', scope: 'project', path: join(projectRoot, '.agents', 'skills'),
      source: 'hermes-project', rank: ROOT_RANKS.projectAgents, tier: 0,
    })
    if (config.includeLegacyProjectRoot) {
      await addRoot({
        id: 'project-legacy-hermes', label: 'Project .hermes-skills', scope: 'project', path: join(projectRoot, '.hermes-skills'),
        source: 'hermes-project', rank: ROOT_RANKS.projectLegacy, tier: 0,
      })
    }
  }

  if (config.includeUserRoot) {
    await addRoot({
      id: 'user-hermes', label: 'User Hermes skills', scope: 'user', path: join(hermesHome, 'skills'),
      source: 'hermes-user', rank: ROOT_RANKS.user, tier: 1,
    })
  }

  if (config.includeCreateDir) {
    const createDir = resolveHermesPath(skillsConfig.create_dir, hermesHome)
    if (createDir !== undefined) {
      await addRoot({
        id: 'create-dir-hermes', label: 'Hermes create_dir', scope: 'user', path: createDir,
        source: 'hermes-external', rank: ROOT_RANKS.createDir, tier: 2,
      })
    }
  }

  if (config.includeExternalDirs) {
    const externalDirs = stringList(skillsConfig.external_dirs)
      .map(entry => resolveHermesPath(entry, hermesHome))
      .filter(Boolean)
    for (const [index, path] of externalDirs.entries()) {
      await addRoot({
        id: `external-hermes-${index + 1}`, label: `Hermes external dir ${index + 1}`, scope: 'user', path,
        source: 'hermes-external', rank: ROOT_RANKS.external + index, tier: 3,
      })
    }
  }

  for (const [index, path] of config.extraSkillDirs.entries()) {
    await addRoot({
      id: `extra-hermes-${index + 1}`, label: `Extra Hermes dir ${index + 1}`, scope: 'user', path,
      source: 'hermes-external', rank: ROOT_RANKS.extra + index, tier: 4,
    })
  }

  for (const [index, path] of config.bundledSkillDirs.entries()) {
    await addRoot({
      id: `bundled-hermes-${index + 1}`, label: `Bundled Hermes dir ${index + 1}`, scope: 'user', path,
      source: 'hermes-bundled', rank: ROOT_RANKS.bundled + index, tier: 5,
    })
  }

  return {
    cwd,
    projectRoot,
    hermesHome,
    configPath: configFile.path,
    configError: configFile.error,
    configExists: configFile.exists,
    skillsConfig,
    projectTrusted,
    roots,
  }
}

function extractSkillsBlock(raw) {
  const lines = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^skills:\s*(?:#.*)?$/.test(line)) {
      let end = index + 1
      while (end < lines.length) {
        const candidate = lines[end]
        if (/^\S/.test(candidate) && !candidate.trimStart().startsWith('#')) break
        end += 1
      }
      return lines.slice(index, end).join('\n')
    }
    if (/^skills:\s*\S/.test(line)) return line
  }
  return undefined
}

function optionalAbsolutePath(value, label) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !isAbsolute(value)) throw new Error(`${label} must be an absolute path`)
  if (value.includes('\0')) throw new Error(`${label} contains an unsupported character`)
  return resolve(value)
}

function absolutePathList(value, label) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${label} must be an array of absolute paths`)
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || !isAbsolute(entry)) {
      throw new Error(`${label}[${index}] must be an absolute path`)
    }
    if (entry.includes('\0')) throw new Error(`${label}[${index}] contains an unsupported character`)
    return resolve(entry)
  })
}

function booleanField(value, fallback, label) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new Error(`${label} must be a boolean`)
  return value
}

function boundedInteger(value, fallback, min, max, label) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} must be a finite number`)
  return Math.min(max, Math.max(min, Math.round(value)))
}

function stringField(value, fallback, label) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} must be a non-empty string`)
  return value.trim()
}

/** Normalize a scalar-or-array string list, including Hermes JSON-array strings. */
export function stringList(value) {
  if (value === undefined || value === null) return []
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return []
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) return parsed.map(item => String(item).trim()).filter(Boolean)
      } catch {}
      return trimmed.slice(1, -1).split(',').map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
    }
    return [trimmed]
  }
  if (!Array.isArray(value)) return []
  return value.map(item => String(item).trim()).filter(Boolean)
}

function recordValue(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function isAbsent(error) {
  return error !== null && typeof error === 'object' && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
