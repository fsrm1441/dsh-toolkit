/**
 * Polling watcher for Hermes skill roots.
 *
 * A local bundle cannot depend on Chokidar from the host's install tree, and
 * recursive `fs.watch` is not portable. This watcher polls a compact
 * (path, mtime, size) signature instead, coalesces one invalidation per
 * detected batch, and also accepts first-party `fs/observed` hints.
 *
 * @module @local/dsh-hermes-skill/lib/watch
 */

import { readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { EXCLUDED_DIRS, SUPPORT_DIRS } from './discovery.js'

/** Poll-based invalidation manager. */
export class HermesSkillWatcher {
  /**
   * @param {import('@deepseek-ai/cordis').Context | undefined} ctx
   * @param {() => void} invalidate
   * @param {ReturnType<import('./config.js').normalizeConfig>} config
   */
  constructor(ctx, invalidate, config) {
    this.ctx = ctx
    this.invalidate = invalidate
    this.config = config
    this.roots = []
    this.configPath = undefined
    this.signature = undefined
    this.timer = undefined
    this.scanning = false
    this.closing = false
  }

  /** Attach to the roots resolved by the latest lookup. */
  observe(roots, configPath) {
    if (this.closing) return
    this.roots = roots
    this.configPath = configPath
    if (this.config.watch) this.start()
  }

  start() {
    if (this.timer !== undefined || this.closing) return
    this.timer = setInterval(() => { void this.check() }, this.config.watchIntervalMs)
    this.timer.unref?.()
  }

  /** Invalidate immediately after a first-party write/edit under a root. */
  observeHostMutation(path) {
    if (this.closing || typeof path !== 'string') return
    const normalized = resolve(path)
    if (!this.roots.some(root => isContained(root.path, normalized))) return
    if (!/(?:^|[\\/])(?:SKILL\.md|[^\\/]+\.md)$/i.test(normalized)) return
    this.signature = undefined
    this.invalidate()
  }

  async check() {
    if (this.closing || this.scanning || this.roots.length === 0) return
    this.scanning = true
    try {
      const next = await collectSignature(this.roots, this.config, this.configPath)
      if (this.signature !== undefined && !sameSignature(this.signature, next)) {
        this.signature = next
        this.invalidate()
      } else {
        this.signature = next
      }
    } catch (error) {
      this.ctx?.logger?.warn?.(`hermes-skill: failed to poll skill roots: ${errorMessage(error)}`)
    } finally {
      this.scanning = false
    }
  }

  async dispose() {
    this.closing = true
    if (this.timer !== undefined) {
      clearInterval(this.timer)
      this.timer = undefined
    }
    this.roots = []
  }
}

/**
 * Build a compact signature of relevant files, directories and the Hermes
 * config file. The signature is intentionally cheap: it stats entries but
 * never reads skill bodies or parses frontmatter.
 */
export async function collectSignature(roots, config, configPath) {
  const signature = new Map()
  if (configPath !== undefined) {
    try {
      const info = await stat(configPath)
      signature.set('config', `${info.mtimeMs}:${info.size}`)
    } catch {}
  }

  for (const root of roots) {
    let rootIsDirectory = false
    try {
      rootIsDirectory = (await stat(root.path)).isDirectory()
    } catch {}
    if (!rootIsDirectory) {
      signature.set(`root:${root.id}`, 'missing')
      continue
    }
    signature.set(`root:${root.id}`, 'present')
    const visited = new Set()
    const walk = async (directory, depth) => {
      if (depth > config.maxDepth) return
      let dirents
      try {
        dirents = await readdir(directory, { withFileTypes: true, encoding: 'utf8' })
      } catch {
        return
      }
      const hasSkillMd = dirents.some(entry => entry.name === 'SKILL.md' && !entry.isDirectory())
      for (const dirent of dirents) {
        const path = join(directory, dirent.name)
        let kind = dirent.isDirectory() ? 'directory' : dirent.isFile() ? 'file' : undefined
        if (dirent.isSymbolicLink()) {
          try {
            const info = await stat(path)
            kind = info.isDirectory() ? 'directory' : info.isFile() ? 'file' : undefined
          } catch {
            continue
          }
        }
        if (kind === 'directory') {
          if (EXCLUDED_DIRS.has(dirent.name)) continue
          if (hasSkillMd && SUPPORT_DIRS.has(dirent.name)) continue
          let real
          try {
            real = await realpath(path)
          } catch {
            continue
          }
          if (visited.has(real)) continue
          visited.add(real)
          signature.set(`dir:${root.id}:${relative(root.path, path).split(sep).join('/')}`, 'present')
          await walk(path, depth + 1)
          continue
        }
        if (kind !== 'file') continue
        if (dirent.name !== 'SKILL.md' && !/\.md$/i.test(dirent.name)) continue
        try {
          const info = await stat(path)
          signature.set(
            `file:${root.id}:${relative(root.path, path).split(sep).join('/')}`,
            `${info.mtimeMs}:${info.size}`,
          )
        } catch {}
      }
    }
    await walk(root.path, 0)
  }
  return signature
}

function sameSignature(left, right) {
  if (left.size !== right.size) return false
  for (const [key, value] of left) if (right.get(key) !== value) return false
  return true
}

function isContained(root, path) {
  const child = relative(resolve(root), resolve(path))
  return child.length > 0 && child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child)
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
