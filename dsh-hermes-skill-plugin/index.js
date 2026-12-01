/**
 * Host half of the Hermes skill bundle.
 *
 * Registers a read-only `ctx.skills` provider that discovers Hermes Agent
 * skills from the Hermes home and project roots, maps their frontmatter onto
 * the DSH catalog, and loads their bodies on demand. A same-origin Settings
 * route exposes the discovered inventory and diagnostics; the bundle never
 * writes Hermes files.
 *
 * @module @local/dsh-hermes-skill
 */

import { readFile, stat } from 'node:fs/promises'
import { normalizeConfig, resolveHermesRoots } from './lib/config.js'
import { inspectHermesSkills, scanHermesSkills } from './lib/discovery.js'
import { parseHermesSkill } from './lib/frontmatter.js'
import { HermesSkillWatcher } from './lib/watch.js'

export const name = 'hermes-skill'

/** The provider is only useful when the skill registry is mounted. */
export const inject = ['skills']

export const STATUS_PATH = '/api/hermes-skill.status'

/** Short note prepended to loaded Hermes bodies to bridge tool vocabulary. */
export const HERMES_COMPATIBILITY_NOTE = [
  '> Imported from Hermes Agent. Files referenced by this skill live under its skill directory and can be read directly.',
  '> Where this skill names a Hermes-only tool, use the closest tool available in this session (terminal -> pwsh/bash, web_extract -> web fetch, skill_view(..., file_path=...) -> a direct file read).',
].join('\n')

/**
 * Read-only skill provider backed by Hermes skill directories.
 */
export class HermesSkillProvider {
  /**
   * @param {import('@deepseek-ai/cordis').Context} ctx
   * @param {{ signal: AbortSignal, invalidate: () => void }} control
   * @param {ReturnType<typeof normalizeConfig>} config
   */
  constructor(ctx, control, config) {
    this.ctx = ctx
    this.name = config.providerName
    this.config = config
    this.control = control
    this.watcher = new HermesSkillWatcher(ctx, () => control.invalidate(), config)
    this.last = undefined
    control.signal.addEventListener('abort', () => { void this.dispose() }, { once: true })
  }

  /**
   * Discover Hermes skills for a workspace.
   * @param {{ cwd?: string, signal?: AbortSignal }} options
   */
  async list(options = {}) {
    const resolved = await resolveHermesRoots(this.config, options)
    const scan = await scanHermesSkills(this.config, resolved, options)
    this.last = { resolved, scan }
    this.watcher.observe(resolved.roots, resolved.configPath)
    for (const diagnostic of scan.diagnostics) {
      if (diagnostic.severity === 'error') {
        this.ctx?.logger?.warn?.(`hermes-skill: ${diagnostic.message} (${diagnostic.path ?? diagnostic.root ?? 'unknown'})`)
      }
    }
    const candidates = scan.entries
      .filter(entry => entry.visible && entry.candidate !== undefined)
      .map(entry => entry.candidate)
      .sort((left, right) => left.name.localeCompare(right.name))
    return scan.complete ? candidates : { candidates, complete: false }
  }

  /**
   * Load a full skill body from disk. Always re-reads the file so body edits
   * need no cache invalidation.
   * @param {import('./lib/discovery.js').HermesSkillCandidate} candidate
   * @param {{ cwd?: string, signal?: AbortSignal }} options
   */
  async get(candidate, options = {}) {
    const locator = candidate?.locator
    if (locator === null || typeof locator !== 'object' || typeof locator.path !== 'string') return undefined
    try {
      options.signal?.throwIfAborted()
      const info = await stat(locator.path)
      if (!info.isFile() || info.size > this.config.maxSkillBytes) return undefined
      const raw = await readFile(locator.path, { encoding: 'utf8', signal: options.signal })
      const parsed = parseHermesSkill(raw, {
        format: locator.format === 'flat' ? 'flat' : 'bundle',
        filePath: locator.path,
        directory: locator.directory,
        rootPath: locator.rootPath,
        relativePath: locator.relativePath,
      })
      options.signal?.throwIfAborted()
      return {
        name: parsed.name,
        description: parsed.description,
        ...(parsed.whenToUse === undefined ? {} : { whenToUse: parsed.whenToUse }),
        invocation: parsed.invocation,
        source: candidate.source,
        provider: this.name,
        resourceBase: { kind: 'directory', path: locator.directory },
        path: locator.path,
        metadata: parsed.metadata,
        content: withCompatibilityNote(parsed.body, this.config.compatibilityNote),
      }
    } catch (error) {
      if (options.signal?.aborted) options.signal.throwIfAborted()
      this.ctx?.logger?.warn?.(`hermes-skill: failed to load ${locator.path}: ${errorMessage(error)}`)
      return undefined
    }
  }

  /** Invalidate after a first-party write/edit touched a watched path. */
  observeHostMutation(path) {
    this.watcher.observeHostMutation(path)
  }

  /** Last discovery diagnostics, for tests and local introspection. */
  diagnostics() {
    return this.last?.scan?.diagnostics ?? []
  }

  /** Latest inspection, used by the Settings route when available. */
  inspection() {
    return this.last
  }

  async dispose() {
    await this.watcher.dispose()
  }
}

/**
 * Register the provider, the optional Settings status route, and a filesystem
 * mutation hint listener.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} rawConfig
 */
export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig)
  let provider

  ctx.effect(
    () => ctx.skills.registerProvider((control) => {
      provider = new HermesSkillProvider(ctx, control, config)
      return provider
    }),
    'hermes-skill: provider',
  )

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (scope) => {
      scope.effect(() => scope.connection.fetch.register({
        path: STATUS_PATH,
        methods: ['GET'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            const url = new URL(request.url, 'http://localhost')
            const cwd = url.searchParams.get('cwd')?.trim() || undefined
            return jsonResponse(await inspectHermesSkills(config, { cwd }))
          } catch (error) {
            return jsonResponse({ error: errorMessage(error) }, 400)
          }
        },
      }), `hermes-skill: ${STATUS_PATH}`)
    })
  }

  if (typeof ctx.on === 'function') {
    ctx.on('fs/observed', (target, _observation, actor) => {
      if (provider === undefined) return
      const toolName = actor !== undefined && typeof actor === 'object' && 'name' in actor ? actor.name : undefined
      if (toolName !== 'write' && toolName !== 'edit') return
      const path = target !== undefined && typeof target === 'object'
        ? (target.displayPath ?? target.path)
        : undefined
      if (typeof path === 'string') provider.observeHostMutation(path)
    })
  }
}

/** Prepend the compatibility note unless it is already present. */
export function withCompatibilityNote(body, enabled = true) {
  if (!enabled || body.startsWith('> Imported from Hermes Agent.')) return body
  return `${HERMES_COMPATIBILITY_NOTE}\n\n${body}`
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
