/**
 * Host half of the skill manager bundle.
 *
 * The manager edits ordinary directory-bundle (`<name>/SKILL.md`) and flat
 * (`<name>.md`) skills under the four local roots discovered by
 * `@deepseek-ai/dsh-skill-filesystem`. It deliberately manages files, not a
 * second skill registry: reads, writes, and deletes are constrained to known
 * direct children of a selected root, and the filesystem provider's watcher
 * publishes the change to agents.
 *
 * @module @local/dsh-skill-manager
 */

import { randomUUID } from 'node:crypto'
import { access, lstat, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export const name = 'skill-manager'

/** The agent tool needs the tool registry; routes are mounted separately. */
export const inject = ['tools']

export const STATUS_PATH = '/api/skill-manager.status'
export const GET_PATH = '/api/skill-manager.get'
export const SAVE_PATH = '/api/skill-manager.save'
export const DELETE_PATH = '/api/skill-manager.delete'

const TOOL_NAME = 'skill_manage'
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DEFAULT_MAX_SKILL_BYTES = 1024 * 1024
const MAX_SKILL_BYTES_CAP = 8 * 1024 * 1024
const DEFAULT_MAX_SKILLS = 500
const MAX_SKILLS_CAP = 5000
const MAX_DESCRIPTION_LENGTH = 4000
const MAX_WHEN_TO_USE_LENGTH = 4000
const MAX_INCOMING_BODY_BYTES = 2 * 1024 * 1024
const ROOT_IDS = ['project-dsh', 'project-agents', 'user-dsh', 'user-agents']

/** Resolve and validate plugin configuration. */
export function normalizeConfig(raw = {}) {
  const config = raw !== null && typeof raw === 'object' ? raw : {}
  return {
    projectRoot: optionalAbsolutePath(config.projectRoot, 'projectRoot'),
    dshHome: optionalAbsolutePath(config.dshHome, 'dshHome'),
    agentsHome: optionalAbsolutePath(config.agentsHome, 'agentsHome'),
    maxSkillBytes: boundedInteger(
      config.maxSkillBytes,
      DEFAULT_MAX_SKILL_BYTES,
      4 * 1024,
      MAX_SKILL_BYTES_CAP,
    ),
    maxSkills: boundedInteger(config.maxSkills, DEFAULT_MAX_SKILLS, 1, MAX_SKILLS_CAP),
    defaultScope: config.defaultScope === 'user' ? 'user' : 'project',
  }
}

function optionalAbsolutePath(value, label) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !isAbsolute(value)) {
    throw new Error(`${label} must be an absolute path`)
  }
  if (value.includes('\0')) throw new Error(`${label} contains an unsupported character`)
  return resolve(value)
}

function boundedInteger(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function isAbsent(error) {
  return error !== null && typeof error === 'object'
    && (error.code === 'ENOENT' || error.code === 'ENOTDIR')
}

function skillNameError(name) {
  return `skill name must be kebab-case (${SKILL_NAME_PATTERN}), got ${JSON.stringify(name)}`
}

function assertSkillName(name) {
  if (typeof name !== 'string' || !SKILL_NAME_PATTERN.test(name)) {
    throw new Error(skillNameError(name))
  }
  return name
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

function defaultHome(configured, environmentName, fallbackDirectory) {
  if (configured !== undefined) return configured
  const fromEnvironment = process.env[environmentName]
  if (typeof fromEnvironment === 'string' && fromEnvironment.trim() !== '') {
    return resolve(fromEnvironment)
  }
  return join(homedir(), fallbackDirectory)
}

/**
 * Resolve the four writable roots alongside the project root used for this
 * lookup. A tool call passes the calling session's cwd; Settings passes an
 * explicit workspace path, or the configured/process cwd is used.
 */
export async function resolveRoots(config, options = {}) {
  const cwd = typeof options.cwd === 'string' && options.cwd.trim() !== ''
    ? resolve(options.cwd)
    : (config.projectRoot ?? process.cwd())
  const projectRoot = config.projectRoot ?? await findProjectRoot(cwd)
  const dshHome = defaultHome(config.dshHome, 'DSH_HOME', '.dsh')
  const agentsHome = defaultHome(config.agentsHome, 'DSH_AGENTS_HOME', '.agents')
  const definitions = [
    { id: 'project-dsh', scope: 'project', path: join(projectRoot, '.dsh', 'skills'), label: 'Project .dsh' },
    { id: 'project-agents', scope: 'project', path: join(projectRoot, '.agents', 'skills'), label: 'Project .agents' },
    { id: 'user-dsh', scope: 'user', path: join(dshHome, 'skills'), label: 'User .dsh' },
    { id: 'user-agents', scope: 'user', path: join(agentsHome, 'skills'), label: 'User .agents' },
  ]
  const roots = []
  for (const definition of definitions) {
    let exists = false
    try {
      const info = await stat(definition.path)
      exists = info.isDirectory()
    } catch (error) {
      if (!isAbsent(error)) exists = false
    }
    roots.push({ ...definition, exists })
  }
  return { projectRoot, roots }
}

function normalizeScope(value, fallback = 'project') {
  if (value === undefined || value === null || value === '') return fallback
  if (value !== 'project' && value !== 'user') {
    throw new Error('scope must be "project" or "user"')
  }
  return value
}

function normalizeRootId(value) {
  if (value === undefined || value === null || value === '') return undefined
  if (!ROOT_IDS.includes(value)) {
    throw new Error(`root must be one of ${ROOT_IDS.join(', ')}`)
  }
  return value
}

function normalizeFormat(value) {
  if (value === undefined || value === null || value === '') return 'bundle'
  if (value !== 'bundle' && value !== 'flat') {
    throw new Error('format must be "bundle" or "flat"')
  }
  return value
}

async function chooseRoot(config, options) {
  const { roots } = await resolveRoots(config, { cwd: options.cwd })
  const rootId = normalizeRootId(options.root)
  if (rootId !== undefined) {
    const root = roots.find(candidate => candidate.id === rootId)
    if (root === undefined) throw new Error(`unknown skill root ${rootId}`)
    if (options.scope !== undefined && normalizeScope(options.scope, config.defaultScope) !== root.scope) {
      throw new Error(`root ${rootId} belongs to ${root.scope} scope, not ${options.scope}`)
    }
    return root
  }
  const scope = normalizeScope(options.scope, config.defaultScope)
  const root = roots.find(candidate => candidate.id === (scope === 'user' ? 'user-dsh' : 'project-dsh'))
  if (root === undefined) throw new Error(`no ${scope} skill root is available`)
  return root
}

function withinRoot(rootPath, targetPath) {
  const rel = relative(rootPath, targetPath)
  return rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)
}

function targetFor(root, name, format) {
  assertSkillName(name)
  const target = format === 'flat'
    ? join(root.path, `${name}.md`)
    : join(root.path, name, 'SKILL.md')
  if (!withinRoot(root.path, target)) throw new Error('resolved skill path escaped its root')
  return target
}
/** Split a Markdown file into YAML frontmatter and body. */
export function splitFrontmatter(text) {
  const normalized = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!normalized.startsWith('---\n')) return undefined
  let lineStart = 4
  while (lineStart <= normalized.length) {
    const newline = normalized.indexOf('\n', lineStart)
    const lineEnd = newline < 0 ? normalized.length : newline
    if (normalized.slice(lineStart, lineEnd) === '---') {
      return {
        normalized,
        frontmatter: normalized.slice(4, lineStart),
        body: normalized.slice(newline < 0 ? normalized.length : newline + 1),
      }
    }
    if (newline < 0) return undefined
    lineStart = newline + 1
  }
  return undefined
}

/** Parse top-level frontmatter fields while preserving their original lines. */
export function parseFrontmatterFields(frontmatter) {
  const fields = []
  let current
  for (const line of frontmatter.split('\n')) {
    if (/^[A-Za-z0-9_-]+:/.test(line)) {
      current = { key: line.slice(0, line.indexOf(':')), lines: [line] }
      fields.push(current)
    } else if (current !== undefined) {
      current.lines.push(line)
    }
  }
  return fields
}

function scalarFromField(field) {
  const first = field.lines[0]
  const raw = first.slice(first.indexOf(':') + 1).trim()
  if (raw === '') return ''
  if (/^[|>][+-]?$/.test(raw)) {
    const rest = field.lines.slice(1)
    const nonBlank = rest.filter(line => line.trim() !== '')
    const indent = nonBlank.length === 0
      ? 0
      : Math.min(...nonBlank.map(line => line.match(/^[ \t]*/)?.[0].length ?? 0))
    const lines = rest.map(line => line.slice(Math.min(indent, line.match(/^[ \t]*/)?.[0].length ?? 0)))
    return raw.startsWith('>')
      ? lines.join(' ').replace(/\s+/g, ' ').trim()
      : lines.join('\n').replace(/\n+$/, '')
  }
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try { return JSON.parse(raw) } catch { return raw.slice(1, -1) }
  }
  if (raw.startsWith("'") && raw.endsWith("'")) {
    return raw.slice(1, -1).replace(/''/g, "'")
  }
  if (raw === 'true') return true
  if (raw === 'false') return false
  if (raw === 'null' || raw === '~') return null
  return raw
}

function fieldValue(fields, key) {
  const field = fields.find(candidate => candidate.key === key)
  return field === undefined ? undefined : scalarFromField(field)
}

function stringField(fields, key) {
  const value = fieldValue(fields, key)
  return typeof value === 'string' ? value.trim() : undefined
}

function invocationBoolean(fields, key, label, fallback) {
  const value = fieldValue(fields, key)
  if (value === undefined) return fallback
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['true', 'yes', 'on', '1'].includes(normalized)) return true
    if (['false', 'no', 'off', '0'].includes(normalized)) return false
  }
  throw new Error(`${label} must be a boolean`)
}

/**
 * Parse one managed Markdown skill. Throws with a user-fixable message when
 * required frontmatter is missing or malformed.
 */
export function parseSkillMarkdown(text, filePath = '<inline>') {
  const parts = splitFrontmatter(text)
  if (parts === undefined) throw new Error('missing YAML frontmatter')
  const fields = parseFrontmatterFields(parts.frontmatter)
  const name = stringField(fields, 'name')
  const description = stringField(fields, 'description')
  if (name === undefined || name === '') throw new Error('frontmatter requires a non-empty name')
  assertSkillName(name)
  if (description === undefined || description === '') {
    throw new Error('frontmatter requires a non-empty description')
  }
  const whenToUse = stringField(fields, 'whenToUse')
  return {
    path: filePath,
    name,
    description,
    ...(whenToUse === undefined || whenToUse === '' ? {} : { whenToUse }),
    invocation: {
      modelInvocable: invocationBoolean(fields, 'disable-model-invocation', 'disable-model-invocation', false) === false,
      userInvocable: invocationBoolean(fields, 'user-invocable', 'user-invocable', true),
    },
    frontmatter: parts.frontmatter,
    body: parts.body.trim(),
    fields,
    content: parts.normalized,
  }
}

function fieldLines(key, value) {
  if (typeof value === 'boolean') return [`${key}: ${value}`]
  return [`${key}: ${JSON.stringify(value)}`]
}

function setField(fields, key, value) {
  const index = fields.findIndex(field => field.key === key)
  if (value === undefined || value === null) {
    if (index >= 0) fields.splice(index, 1)
    return
  }
  const lines = fieldLines(key, value)
  if (index >= 0) fields[index] = { key, lines }
  else fields.push({ key, lines })
}

/** Render a complete skill file from structured values. */
export function renderSkillMarkdown(input) {
  const name = assertSkillName(String(input.name ?? ''))
  const description = requireText(input.description, 'description', MAX_DESCRIPTION_LENGTH)
  const whenToUse = optionalText(input.whenToUse, 'whenToUse', MAX_WHEN_TO_USE_LENGTH)
  const body = requireText(input.body, 'body', undefined)
  const modelInvocable = input.modelInvocable !== false
  const userInvocable = input.userInvocable !== false
  const fields = [
    ...fieldLines('name', name),
    ...fieldLines('description', description),
    ...(whenToUse === undefined ? [] : fieldLines('whenToUse', whenToUse)),
    ...(modelInvocable ? [] : fieldLines('disable-model-invocation', true)),
    ...(userInvocable ? [] : fieldLines('user-invocable', false)),
  ]
  return `---\n${fields.join('\n')}\n---\n\n${body.trim()}\n`
}

/**
 * Apply a partial update to existing Markdown while preserving unrelated
 * frontmatter keys and their order.
 */
export function updateSkillMarkdown(text, updates = {}) {
  const parsed = parseSkillMarkdown(text)
  if (updates.description !== undefined) {
    setField(parsed.fields, 'description', requireText(updates.description, 'description', MAX_DESCRIPTION_LENGTH))
  }
  if (updates.whenToUse !== undefined) {
    const value = optionalText(updates.whenToUse, 'whenToUse', MAX_WHEN_TO_USE_LENGTH)
    setField(parsed.fields, 'whenToUse', value)
  }
  if (updates.modelInvocable !== undefined) {
    if (typeof updates.modelInvocable !== 'boolean') throw new Error('modelInvocable must be a boolean')
    setField(parsed.fields, 'disable-model-invocation', updates.modelInvocable ? null : true)
  }
  if (updates.userInvocable !== undefined) {
    if (typeof updates.userInvocable !== 'boolean') throw new Error('userInvocable must be a boolean')
    setField(parsed.fields, 'user-invocable', updates.userInvocable ? null : false)
  }
  if (updates.body !== undefined) {
    requireText(updates.body, 'body', undefined)
  }
  const frontmatter = parsed.fields.map(field => field.lines.join('\n')).join('\n')
  const body = updates.body === undefined ? parsed.body : String(updates.body).trim()
  return `---\n${frontmatter}\n---\n\n${body}\n`
}

function requireText(value, label, maxLength) {
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  const text = value.trim()
  if (text === '') throw new Error(`${label} must not be empty`)
  if (maxLength !== undefined && text.length > maxLength) {
    throw new Error(`${label} must be at most ${maxLength} characters`)
  }
  if (text.includes('\0')) throw new Error(`${label} contains an unsupported character`)
  return text
}

function optionalText(value, label, maxLength) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  const text = value.trim()
  if (text === '') return undefined
  if (maxLength !== undefined && text.length > maxLength) {
    throw new Error(`${label} must be at most ${maxLength} characters`)
  }
  if (text.includes('\0')) throw new Error(`${label} contains an unsupported character`)
  return text
}
async function readDocument(filePath, config) {
  let info
  try {
    info = await lstat(filePath)
  } catch (error) {
    if (isAbsent(error)) return undefined
    throw error
  }
  if (info.isSymbolicLink()) throw new Error('symbolic links are not managed by this tool')
  if (!info.isFile()) throw new Error('skill entry is not a regular file')
  if (info.size > config.maxSkillBytes) {
    throw new Error(`skill file is larger than ${config.maxSkillBytes} bytes`)
  }
  const text = await readFile(filePath, 'utf8')
  const parsed = parseSkillMarkdown(text, filePath)
  return {
    ...parsed,
    bytes: Buffer.byteLength(text, 'utf8'),
    updatedAt: info.mtime.toISOString(),
  }
}

function invalidCandidate(root, filePath, format, directory, error, nameHint) {
  return {
    name: nameHint,
    description: '',
    invocation: { modelInvocable: true, userInvocable: true },
    scope: root.scope,
    root: root.id,
    rootLabel: root.label,
    path: filePath,
    ...(directory === undefined ? {} : { directory }),
    format,
    editable: false,
    invalid: true,
    error: messageOf(error),
  }
}

async function candidateFromFile(root, filePath, format, directory, nameHint) {
  try {
    const document = await readDocument(filePath, root.config)
    return {
      name: document.name,
      description: document.description,
      ...(document.whenToUse === undefined ? {} : { whenToUse: document.whenToUse }),
      invocation: document.invocation,
      scope: root.scope,
      root: root.id,
      rootLabel: root.label,
      path: filePath,
      ...(directory === undefined ? {} : { directory }),
      format,
      editable: true,
      invalid: false,
      bytes: document.bytes,
      updatedAt: document.updatedAt,
    }
  } catch (error) {
    return invalidCandidate(root, filePath, format, directory, error, nameHint ?? basename(filePath))
  }
}

async function scanRoot(root, config) {
  let entries
  try {
    entries = await readdir(root.path, { withFileTypes: true })
  } catch (error) {
    if (isAbsent(error)) return { candidates: [], diagnostics: [] }
    return { candidates: [], diagnostics: [`${root.id}: ${messageOf(error)}`] }
  }
  const candidates = []
  const diagnostics = []
  for (const entry of entries) {
    const entryPath = join(root.path, entry.name)
    try {
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue
        const skillPath = join(entryPath, 'SKILL.md')
        let info
        try { info = await lstat(skillPath) } catch (error) {
          if (isAbsent(error)) continue
          throw error
        }
        if (!info.isFile()) {
          candidates.push(invalidCandidate(root, skillPath, 'bundle', entryPath, new Error('SKILL.md is not a regular file'), entry.name))
          continue
        }
        candidates.push(await candidateFromFile({ ...root, config }, skillPath, 'bundle', entryPath, entry.name))
      } else if (entry.isFile() && entry.name.endsWith('.md') && !entry.name.startsWith('.')) {
        candidates.push(await candidateFromFile({ ...root, config }, entryPath, 'flat', undefined, entry.name.slice(0, -3)))
      }
    } catch (error) {
      diagnostics.push(`${root.id}/${entry.name}: ${messageOf(error)}`)
    }
  }
  return { candidates, diagnostics }
}

/**
 * List managed local skills. Project scope follows the supplied cwd; user
 * scope remains available even when no project root exists.
 */
export async function listSkills(config, options = {}) {
  const scope = options.scope === undefined || options.scope === 'all'
    ? 'all'
    : normalizeScope(options.scope, config.defaultScope)
  const { projectRoot, roots } = await resolveRoots(config, { cwd: options.cwd })
  const selected = roots.filter(root => scope === 'all' || root.scope === scope)
  const skills = []
  const diagnostics = []
  let truncated = false
  for (const root of selected) {
    const observed = await scanRoot(root, config)
    diagnostics.push(...observed.diagnostics)
    for (const candidate of observed.candidates) {
      if (skills.length >= config.maxSkills) {
        truncated = true
        break
      }
      skills.push(candidate)
    }
    if (truncated) break
  }
  skills.sort((left, right) => String(left.name).localeCompare(String(right.name)) || left.root.localeCompare(right.root))
  return {
    workspace: { projectRoot },
    roots: roots.map(root => ({ id: root.id, scope: root.scope, label: root.label, path: root.path, exists: root.exists })),
    skills,
    diagnostics,
    truncated,
    complete: diagnostics.length === 0 && !truncated,
  }
}

async function findManagedSkill(config, input, options = {}) {
  const name = assertSkillName(input.name)
  const listing = await listSkills(config, {
    cwd: input.cwd,
    scope: input.scope,
  })
  let matches = listing.skills.filter(skill => skill.name === name)
  const rootId = normalizeRootId(input.root)
  if (rootId !== undefined) matches = matches.filter(skill => skill.root === rootId)
  if (matches.length === 0) throw new Error(`skill ${JSON.stringify(name)} was not found in the managed roots`)
  if (matches.length > 1) {
    throw new Error(`skill ${JSON.stringify(name)} exists in multiple roots; set root to one of: ${matches.map(skill => skill.root).join(', ')}`)
  }
  const match = matches[0]
  if (match.invalid && options.allowInvalid !== true) {
    throw new Error(`skill ${JSON.stringify(name)} is invalid: ${match.error}`)
  }
  return match
}

/** Read one managed skill, including its current Markdown body. */
export async function getSkill(config, input) {
  const candidate = await findManagedSkill(config, input)
  const document = await readDocument(candidate.path, config)
  if (document === undefined) throw new Error(`skill ${JSON.stringify(candidate.name)} disappeared while reading`)
  return {
    ...candidate,
    content: document.content,
    frontmatter: document.frontmatter,
    body: document.body,
  }
}

function totalSkillBytes(content, config) {
  const bytes = Buffer.byteLength(content, 'utf8')
  if (bytes > config.maxSkillBytes) {
    throw new Error(`skill file would be ${bytes} bytes, above the ${config.maxSkillBytes}-byte limit`)
  }
  return bytes
}

async function writeAtomic(filePath, content) {
  const directory = dirname(filePath)
  await mkdir(directory, { recursive: true })
  const temporary = join(directory, `.${process.pid}-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, content, 'utf8')
    try {
      await rename(temporary, filePath)
    } catch (error) {
      // Windows may report a sharing/EEXIST race when replacing a file.
      if (error !== null && typeof error === 'object'
        && (error.code === 'EEXIST' || error.code === 'EPERM')) {
        await rm(filePath, { force: true })
        await rename(temporary, filePath)
      } else {
        throw error
      }
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** Create a new directory-bundle or flat skill under one managed root. */
export async function createSkill(config, input) {
  const root = await chooseRoot(config, input)
  const name = assertSkillName(input.name)
  const format = normalizeFormat(input.format)
  const content = renderSkillMarkdown({ ...input, name })
  const bytes = totalSkillBytes(content, config)
  const target = targetFor(root, name, format)
  try {
    await lstat(target)
    throw new Error(`a skill entry already exists at ${target}`)
  } catch (error) {
    if (!isAbsent(error)) throw error
  }
  if (format === 'bundle') {
    await mkdir(root.path, { recursive: true })
    await mkdir(join(root.path, name))
  }
  await writeAtomic(target, content)
  const whenToUse = optionalText(input.whenToUse, 'whenToUse', MAX_WHEN_TO_USE_LENGTH)
  return {
    action: 'create',
    skill: {
      name,
      description: String(input.description).trim(),
      ...(whenToUse === undefined ? {} : { whenToUse }),
      invocation: { modelInvocable: input.modelInvocable !== false, userInvocable: input.userInvocable !== false },
      scope: root.scope,
      root: root.id,
      rootLabel: root.label,
      path: target,
      format,
      bytes,
      editable: true,
      invalid: false,
    },
  }
}

/** Update metadata and/or body of an existing managed skill. */
export async function updateSkill(config, input) {
  const candidate = await findManagedSkill(config, input)
  const document = await readDocument(candidate.path, config)
  if (document === undefined) throw new Error('skill disappeared while updating')
  const updates = {}
  for (const key of ['description', 'whenToUse', 'body', 'modelInvocable', 'userInvocable']) {
    if (Object.prototype.hasOwnProperty.call(input, key)) updates[key] = input[key]
  }
  if (Object.keys(updates).length === 0) {
    throw new Error('provide at least one of description, whenToUse, body, modelInvocable, or userInvocable')
  }
  const content = updateSkillMarkdown(document.content, updates)
  const bytes = totalSkillBytes(content, config)
  await writeAtomic(candidate.path, content)
  const after = await readDocument(candidate.path, config)
  if (after === undefined) throw new Error('skill disappeared after updating')
  const updated = {
    ...candidate,
    name: after.name,
    description: after.description,
    invocation: after.invocation,
    bytes,
    updatedAt: after.updatedAt,
  }
  if (after.whenToUse === undefined) delete updated.whenToUse
  else updated.whenToUse = after.whenToUse
  return { action: 'update', skill: updated }
}

/** Replace a literal body fragment without reformatting unrelated content. */
export async function patchSkill(config, input) {
  const candidate = await findManagedSkill(config, input)
  const document = await readDocument(candidate.path, config)
  if (document === undefined) throw new Error('skill disappeared while patching')
  const oldText = requireText(input.oldText, 'oldText', undefined)
  if (typeof input.newText !== 'string') throw new Error('newText must be a string')
  let occurrences = 0
  let from = 0
  for (;;) {
    const found = document.body.indexOf(oldText, from)
    if (found < 0) break
    occurrences += 1
    from = found + oldText.length
  }
  if (occurrences === 0) throw new Error('oldText was not found in the skill body')
  if (occurrences > 1 && input.replaceAll !== true) {
    throw new Error(`oldText occurs ${occurrences} times; set replaceAll: true or use a longer unique fragment`)
  }
  let body
  if (input.replaceAll === true) {
    body = document.body.split(oldText).join(input.newText)
  } else {
    const index = document.body.indexOf(oldText)
    body = document.body.slice(0, index) + input.newText + document.body.slice(index + oldText.length)
  }
  const content = updateSkillMarkdown(document.content, { body })
  const bytes = totalSkillBytes(content, config)
  await writeAtomic(candidate.path, content)
  const after = await readDocument(candidate.path, config)
  if (after === undefined) throw new Error('skill disappeared after patching')
  const patched = {
    ...candidate,
    name: after.name,
    description: after.description,
    invocation: after.invocation,
    bytes,
    updatedAt: after.updatedAt,
  }
  if (after.whenToUse === undefined) delete patched.whenToUse
  else patched.whenToUse = after.whenToUse
  return {
    action: 'patch',
    replacements: input.replaceAll === true ? occurrences : 1,
    skill: patched,
  }
}
/** Delete one managed skill after an explicit confirmation. */
export async function deleteSkill(config, input) {
  if (input.confirm !== true) {
    throw new Error('deleting a skill requires confirm: true')
  }
  const candidate = await findManagedSkill(config, input, { allowInvalid: true })
  if (candidate.format === 'bundle') {
    const directory = candidate.directory
    if (typeof directory !== 'string' || dirname(candidate.path) !== directory) {
      throw new Error('refusing to delete an unrecognised bundle layout')
    }
    const info = await lstat(directory)
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error('refusing to delete a non-directory skill bundle')
    }
    await rm(directory, { recursive: true, force: false })
  } else {
    const info = await lstat(candidate.path)
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new Error('refusing to delete a non-file skill entry')
    }
    await rm(candidate.path, { force: false })
  }
  return {
    action: 'delete',
    deleted: true,
    name: candidate.name,
    root: candidate.root,
    scope: candidate.scope,
    format: candidate.format,
    path: candidate.path,
  }
}
function jsonResponse(value, init = {}) {
  return new Response(JSON.stringify(value), {
    ...init,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...(init.headers ?? {}),
    },
  })
}

async function readJsonObject(request) {
  const text = await request.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_INCOMING_BODY_BYTES) {
    throw new Error(`request body exceeds ${MAX_INCOMING_BODY_BYTES} bytes`)
  }
  let value
  try { value = JSON.parse(text) } catch { throw new Error('request body must be valid JSON') }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('request body must be a JSON object')
  }
  return value
}

function cwdFromRequest(request, url) {
  const queryCwd = url.searchParams.get('cwd')
  return queryCwd !== null && queryCwd.trim() !== '' ? queryCwd : undefined
}

function safeErrorResponse(error, status = 400) {
  return jsonResponse({ error: messageOf(error) }, { status })
}

function renderToolResult(value) {
  if (value.action === 'list') {
    const lines = [`${value.skills.length} managed skill(s) in ${value.workspace.projectRoot}.`]
    for (const skill of value.skills) {
      const flags = [
        skill.invalid ? 'invalid' : 'valid',
        `${skill.scope}/${skill.root}`,
        skill.invocation.modelInvocable ? 'model' : 'no-model',
        skill.invocation.userInvocable ? 'user' : 'no-user',
      ]
      lines.push(`- ${skill.name}: ${skill.description || skill.error || ''} [${flags.join(', ')}]`)
    }
    if (value.truncated) lines.push('The list was truncated by the configured skill limit.')
    if (value.diagnostics.length > 0) lines.push(`Diagnostics: ${value.diagnostics.join('; ')}`)
    return lines.join('\n')
  }
  if (value.action === 'get') {
    return `<skill name="${value.skill.name}" root="${value.skill.root}">\n${value.skill.content}\n</skill>`
  }
  if (value.action === 'patch') {
    return `Patched skill ${value.skill.name} (${value.replacements} replacement(s)) at ${value.skill.path}.`
  }
  if (value.action === 'delete') {
    return `Deleted skill ${value.name} from ${value.root} (${value.format}).`
  }
  return `${value.action === 'create' ? 'Created' : 'Updated'} skill ${value.skill.name} at ${value.skill.path}.`
}

function createTool(config) {
  return {
    name: TOOL_NAME,
    description: 'List, read, create, update, patch, and delete local DSH skills. '
      + 'Managed skills are directory bundles (`<name>/SKILL.md`) or flat `<name>.md` files under project '
      + '(.dsh/skills and .agents/skills) or user (DSH_HOME/skills and AGENTS_HOME/skills) roots. '
      + 'Use action=list before editing. Deletion is permanent and requires confirm=true. '
      + 'Writes affect real files and are picked up by the skill provider watcher on the next model step.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'get', 'create', 'update', 'patch', 'delete'],
          description: 'Operation to perform.',
        },
        name: { type: 'string', description: 'Kebab-case skill name. Required by get, create, update, and delete.' },
        scope: {
          type: 'string',
          enum: ['project', 'user', 'all'],
          description: 'Root scope. list defaults to all; write actions default to project (or configured defaultScope).',
        },
        root: {
          type: 'string',
          enum: ROOT_IDS,
          description: 'Exact root. Set this when the same name exists in more than one root.',
        },
        format: {
          type: 'string',
          enum: ['bundle', 'flat'],
          description: 'create only: directory bundle or flat Markdown file. Defaults to bundle.',
        },
        description: { type: 'string', description: 'Short routing description shown in skill catalogs.' },
        whenToUse: { type: 'string', description: 'Optional extra routing guidance. Empty string removes it on update.' },
        body: { type: 'string', description: 'Markdown instruction body. Required by create.' },
        modelInvocable: { type: 'boolean', description: 'Whether the model may see and load this skill. Defaults to true.' },
        userInvocable: { type: 'boolean', description: 'Whether users may invoke this skill with /name. Defaults to true.' },
        oldText: { type: 'string', description: 'patch only: exact literal text to find in the skill body.' },
        newText: { type: 'string', description: 'patch only: replacement text. May be empty.' },
        replaceAll: { type: 'boolean', description: 'patch only: replace every occurrence instead of requiring a unique match.' },
        confirm: { type: 'boolean', description: 'Must be true for delete.' },
        cwd: { type: 'string', description: 'Workspace directory used to resolve project roots. Defaults to the calling session cwd.' },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          action: { type: 'string' },
          workspace: { type: 'object' },
          skills: { type: 'array', items: { type: 'object' } },
          skill: { type: 'object' },
          deleted: { type: 'boolean' },
          replacements: { type: 'integer' },
          name: { type: 'string' },
          root: { type: 'string' },
          scope: { type: 'string' },
          format: { type: 'string' },
          path: { type: 'string' },
        },
        required: ['action'],
        additionalProperties: true,
      },
      render: (_args, value) => [{ type: 'text', text: renderToolResult(value) }],
    },
    async execute(args, exec) {
      const action = args?.action
      if (!['list', 'get', 'create', 'update', 'patch', 'delete'].includes(action)) {
        throw new Error('action must be list, get, create, update, patch, or delete')
      }
      const cwd = typeof args.cwd === 'string' && args.cwd.trim() !== ''
        ? args.cwd
        : exec.agent?.session?.header?.cwd
      if (action === 'list') {
        const result = await listSkills(config, { cwd, scope: args.scope })
        return { action, ...result }
      }
      if (action === 'get') {
        const skill = await getSkill(config, { ...args, cwd })
        return { action, skill }
      }
      if (action === 'create') {
        return createSkill(config, { ...args, cwd, scope: args.scope === 'all' ? undefined : args.scope })
      }
      if (action === 'update') {
        return updateSkill(config, { ...args, cwd, scope: args.scope === 'all' ? undefined : args.scope })
      }
      if (action === 'patch') {
        return patchSkill(config, { ...args, cwd, scope: args.scope === 'all' ? undefined : args.scope })
      }
      return deleteSkill(config, { ...args, cwd, scope: args.scope === 'all' ? undefined : args.scope })
    },
  }
}

/** Host entry: register the agent tool and same-origin Settings routes. */
export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig)
  ctx.effect(() => ctx.tools.register(createTool(config)), 'skill-manager: tool')

  ctx.inject(['connection'], (scope) => {
    // `requestBody` is part of the route contract. Leaving it undefined makes
    // the carrier fall through to its streaming branch and hand a GET a
    // request body stream, so every route states its mode explicitly.
    const route = (path, methods, requestBody, handler) => scope.effect(() => scope.connection.fetch.register({
      path,
      methods,
      requestBody,
      fetch: handler,
    }), `skill-manager: ${path}`)

    route(STATUS_PATH, ['GET'], 'buffered', async request => {
      try {
        const url = new URL(request.url, 'http://localhost')
        const cwd = cwdFromRequest(request, url)
        return jsonResponse(await listSkills(config, { cwd, scope: url.searchParams.get('scope') ?? 'all' }))
      } catch (error) {
        return safeErrorResponse(error)
      }
    })

    route(GET_PATH, ['GET'], 'buffered', async request => {
      try {
        const url = new URL(request.url, 'http://localhost')
        const name = url.searchParams.get('name')
        const root = url.searchParams.get('root') ?? undefined
        const cwd = cwdFromRequest(request, url)
        return jsonResponse({ skill: await getSkill(config, { name, root, cwd }) })
      } catch (error) {
        return safeErrorResponse(error)
      }
    })

    route(SAVE_PATH, ['POST'], 'buffered', async request => {
      try {
        const body = await readJsonObject(request)
        const result = body.action === 'update'
          ? await updateSkill(config, body)
          : await createSkill(config, body)
        return jsonResponse(result)
      } catch (error) {
        return safeErrorResponse(error)
      }
    })

    route(DELETE_PATH, ['POST'], 'buffered', async request => {
      try {
        return jsonResponse(await deleteSkill(config, await readJsonObject(request)))
      } catch (error) {
        return safeErrorResponse(error)
      }
    })
  })
}