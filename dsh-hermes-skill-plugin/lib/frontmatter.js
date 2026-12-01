/**
 * Hermes `SKILL.md` frontmatter parsing and DSH projection.
 *
 * Hermes skills use the same `---` frontmatter envelope as DSH skills but a
 * different metadata vocabulary: top-level version/author/license/platforms,
 * nested `metadata.hermes.*`, prerequisite lists, and optional environment
 * gates. This module maps that vocabulary onto the invocation-neutral fields
 * the DSH skill registry expects while preserving the original frontmatter in
 * `metadata.hermes.frontmatter`.
 *
 * @module @local/dsh-hermes-skill/lib/frontmatter
 */

import { existsSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { parseYaml, YamlSyntaxError } from './yaml.js'

/** DSH's public kebab-case skill-name grammar. */
export const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A skill file that cannot be exposed to DSH, with a stable diagnostic code. */
export class HermesSkillError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message)
    this.name = 'HermesSkillError'
    this.code = code
  }
}

/**
 * Split an optional YAML frontmatter block from a Markdown document.
 * @param {string} raw
 * @returns {{ found: boolean, data?: Record<string, unknown>, body: string, yaml: string }}
 */
export function extractFrontmatter(raw) {
  const normalized = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  if (lines[0]?.trimEnd() !== '---') return { found: false, body: normalized, yaml: '' }

  let close = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trimEnd() === '---') {
      close = index
      break
    }
  }
  if (close < 0) throw new HermesSkillError('unterminated-frontmatter', 'frontmatter opening fence has no closing fence')

  return {
    found: true,
    body: lines.slice(close + 1).join('\n'),
    yaml: lines.slice(1, close).join('\n'),
  }
}

/**
 * Parse one Hermes skill file and project it into a provider-friendly record.
 * @param {string} raw file text
 * @param {{
 *   format: 'bundle' | 'flat',
 *   filePath: string,
 *   directory: string,
 *   rootPath: string,
 *   relativePath: string,
 * }} location
 * @returns {{
 *   name: string,
 *   description: string,
 *   whenToUse?: string,
 *   invocation: { modelInvocable: boolean, userInvocable: boolean },
 *   metadata: Record<string, unknown>,
 *   body: string,
 *   frontmatter: Record<string, unknown>,
 *   hermesMeta: Record<string, unknown>,
 *   tags: string[],
 *   platforms: string[],
 *   environments: string[],
 *   category: string,
 *   relativePath: string,
 *   descriptionFallback: boolean,
 * }}
 */
export function parseHermesSkill(raw, location) {
  const split = extractFrontmatter(raw)
  if (!split.found) {
    throw new HermesSkillError('missing-frontmatter', 'SKILL.md is missing YAML frontmatter')
  }

  let data
  try {
    data = parseYaml(split.yaml)
  } catch (error) {
    const detail = error instanceof YamlSyntaxError ? error.message : String(error)
    throw new HermesSkillError('invalid-frontmatter', `invalid YAML frontmatter: ${detail}`)
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new HermesSkillError('invalid-frontmatter', 'frontmatter must be a YAML mapping')
  }

  const frontmatter = /** @type {Record<string, unknown>} */ (data)
  const fallbackName = location.format === 'bundle'
    ? basename(location.directory)
    : basename(location.filePath).replace(/\.md$/i, '')
  const declaredName = stringValue(frontmatter.name) ?? fallbackName
  const name = declaredName.trim()
  if (!SKILL_NAME_PATTERN.test(name)) {
    throw new HermesSkillError(
      'invalid-name',
      `skill name must be kebab-case (${SKILL_NAME_PATTERN}), got ${JSON.stringify(name)}`,
    )
  }

  let description = stringValue(frontmatter.description)?.trim() ?? ''
  let descriptionFallback = false
  if (description === '') {
    description = firstParagraph(split.body)
    descriptionFallback = description !== ''
  }
  if (description === '') {
    throw new HermesSkillError('missing-description', 'frontmatter requires a non-empty description')
  }

  const invocation = parseInvocation(frontmatter)
  const whenToUse = deriveWhenToUse(frontmatter)
  const hermesMeta = recordValue(recordValue(frontmatter.metadata)?.hermes)
  const tags = stringList(hermesMeta.tags ?? frontmatter.tags)
  const platforms = stringList(frontmatter.platforms)
  const environments = stringList(frontmatter.environments)
  const relativeDirectory = location.format === 'bundle'
    ? dirname(dirname(location.relativePath))
    : dirname(location.relativePath)
  const category = normalizeRelativeDirectory(relativeDirectory)

  const metadata = {
    hermes: {
      version: stringValue(frontmatter.version),
      author: cloneJsonValue(frontmatter.author ?? frontmatter.authors),
      license: stringValue(frontmatter.license),
      platforms,
      environments,
      dependencies: stringList(frontmatter.dependencies),
      tags,
      relatedSkills: stringList(hermesMeta.related_skills),
      category: stringValue(hermesMeta.category ?? frontmatter.category),
      homepage: stringValue(hermesMeta.homepage),
      requiresToolsets: stringList(hermesMeta.requires_toolsets),
      requiresTools: stringList(hermesMeta.requires_tools),
      fallbackForToolsets: stringList(hermesMeta.fallback_for_toolsets),
      fallbackForTools: stringList(hermesMeta.fallback_for_tools),
      prerequisites: cloneJsonValue(frontmatter.prerequisites),
      requiredEnvironmentVariables: cloneJsonValue(frontmatter.required_environment_variables),
      requiredCredentialFiles: cloneJsonValue(frontmatter.required_credential_files),
      blueprint: cloneJsonValue(hermesMeta.blueprint),
      config: cloneJsonValue(hermesMeta.config),
      triggers: stringList(frontmatter.triggers),
      whenToUse: cloneJsonValue(frontmatter.when_to_use ?? frontmatter.whenToUse),
      frontmatter: cloneJsonValue(frontmatter),
      descriptionFallback,
    },
  }

  return {
    name,
    description,
    ...(whenToUse === undefined ? {} : { whenToUse }),
    invocation,
    metadata,
    body: split.body.trim(),
    frontmatter,
    hermesMeta,
    tags,
    platforms,
    environments,
    category,
    relativePath: location.relativePath,
    descriptionFallback,
  }
}

/**
 * True when a Hermes `platforms:` list is compatible with this host.
 * Unknown platform names fail closed, matching Hermes' OS check.
 * @param {unknown} value
 * @param {string} [platform]
 * @returns {boolean}
 */
export function matchesPlatform(value, platform = process.platform) {
  const platforms = stringList(value)
  if (platforms.length === 0) return true
  const map = { macos: 'darwin', osx: 'darwin', windows: 'win32', linux: 'linux' }
  return platforms.some((entry) => {
    const normalized = entry.trim().toLowerCase()
    if (normalized === 'all' || normalized === '*') return true
    return platform.startsWith(map[normalized] ?? normalized)
  })
}

/**
 * True when a Hermes `environments:` relevance gate matches this host.
 * Unknown tags fail open, matching Hermes' offer-time behavior.
 * @param {unknown} value
 * @param {Record<string, string | undefined>} [environment]
 * @returns {boolean}
 */
export function matchesEnvironment(value, environment = process.env) {
  const tags = stringList(value)
  if (tags.length === 0) return true
  return tags.some((tag) => {
    const normalized = tag.trim().toLowerCase()
    if (normalized === 'docker') {
      return existsSync('/.dockerenv') || existsSync('/run/.containerenv')
        || environment.HERMES_DOCKER === '1' || environment.DSH_DOCKER === '1'
    }
    if (normalized === 's6') {
      return existsSync('/run/s6') || existsSync('/package/admin/s6-overlay')
    }
    if (normalized === 'kanban') {
      return Boolean(environment.HERMES_KANBAN_TASK || environment.HERMES_KANBAN_BOARD)
    }
    return true
  })
}

/** Parse DSH invocation fields, accepting Hermes snake_case aliases too. */
function parseInvocation(frontmatter) {
  const disableModel = firstDefined(
    strictBoolean(frontmatter, 'disable-model-invocation', 'disable_model_invocation'),
    false,
  )
  const userInvocable = firstDefined(
    strictBoolean(frontmatter, 'user-invocable', 'user_invocable'),
    true,
  )
  return {
    modelInvocable: disableModel !== true,
    userInvocable: userInvocable !== false,
  }
}

function strictBoolean(data, canonical, alias) {
  let found
  for (const key of [canonical, alias]) {
    if (!Object.hasOwn(data, key)) continue
    const value = data[key]
    let parsed
    if (typeof value === 'boolean') parsed = value
    else if (value === 1 || value === '1') parsed = true
    else if (value === 0 || value === '0') parsed = false
    else if (typeof value === 'string') {
      const lower = value.toLowerCase()
      if (lower === 'true' || lower === 'yes' || lower === 'on') parsed = true
      else if (lower === 'false' || lower === 'no' || lower === 'off') parsed = false
    }
    if (parsed === undefined) {
      throw new HermesSkillError('invalid-invocation', `frontmatter field "${key}" must be a boolean`)
    }
    if (found !== undefined && found !== parsed) {
      throw new HermesSkillError('invalid-invocation', `frontmatter fields "${canonical}" and "${alias}" disagree`)
    }
    found = parsed
  }
  return found
}

function deriveWhenToUse(frontmatter) {
  const direct = frontmatter.whenToUse ?? frontmatter.when_to_use
  const fromDirect = scalarOrListText(direct)
  if (fromDirect !== undefined) return fromDirect
  const triggers = stringList(frontmatter.triggers)
  if (triggers.length > 0) return triggers.join('; ')
  return undefined
}

function scalarOrListText(value) {
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  if (Array.isArray(value)) {
    const parts = value.map(item => stringValue(item)?.trim()).filter(Boolean)
    if (parts.length > 0) return parts.join('; ')
  }
  return undefined
}

function firstParagraph(body) {
  const lines = String(body).split(/\r?\n/)
  let collecting = false
  const parts = []
  for (const raw of lines) {
    const line = raw.trim()
    if (line === '' || line.startsWith('```')) {
      if (collecting) break
      continue
    }
    if (!collecting && line.startsWith('#')) {
      const heading = line.replace(/^#+\s*/, '').trim()
      if (heading !== '') return heading.slice(0, 500)
      continue
    }
    collecting = true
    parts.push(line)
    if (parts.join(' ').length >= 500) break
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 500)
}

function normalizeRelativeDirectory(value) {
  if (value === '' || value === '.' || value === './') return ''
  return value.replaceAll('\\', '/').replace(/^\.\//, '')
}

function stringValue(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

/** Convert a scalar or array into a list of strings, dropping empty entries. */
export function stringList(value) {
  if (value === undefined || value === null) return []
  const source = Array.isArray(value) ? value : [value]
  return source
    .map(item => stringValue(item))
    .filter(item => item !== undefined && item.trim() !== '')
    .map(item => item.trim())
}

function recordValue(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {Record<string, unknown>} */ (value)
    : {}
}

function firstDefined(...values) {
  return values.find(value => value !== undefined)
}

function cloneJsonValue(value) {
  if (value === undefined) return undefined
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return undefined
  }
}
