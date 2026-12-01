import test from 'node:test'
import assert from 'node:assert/strict'

async function loadSection() {
  const moduleUrl = new URL('../client.js', import.meta.url)
  moduleUrl.search = `test=${Math.random().toString(36).slice(2)}`
  let loaded
  const originalWindow = globalThis.window
  globalThis.window = {
    __ModuleLoader__: { load(specification) { loaded = specification } },
  }
  try {
    await import(moduleUrl.href)
  } finally {
    // The component resolves global objects lazily, so keep the fake window.
  }

  const hooks = []
  const effects = new Map()
  let hookIndex = 0
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false) }),
    useState(value) {
      const index = hookIndex++
      if (hooks.length <= index) hooks.push(typeof value === 'function' ? value() : value)
      return [hooks[index], next => { hooks[index] = next }]
    },
    useEffect(effect, deps) {
      const key = deps === undefined ? null : JSON.stringify(deps)
      if (effects.get(effect) === key) return
      effects.set(effect, key)
      queueMicrotask(() => { effect() })
    },
  }

  const dictionaries = {}
  const slots = []
  const app = loaded.factory(name => {
    if (name === 'react') return React
    throw new Error(`unexpected require ${name}`)
  })
  app.apply({
    effect(effect) { return effect() },
    locale: {
      bind: namespace => key => dictionaries[namespace]?.en?.[key] ?? key,
      register(namespace, language, dictionary) {
        dictionaries[namespace] = dictionaries[namespace] ?? {}
        dictionaries[namespace][language] = dictionary
        return () => {}
      },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(specification, component) { slots.push({ specification, component }); return () => {} },
    },
  })

  async function render(times = 3) {
    let tree
    for (let pass = 0; pass < times; pass += 1) {
      hookIndex = 0
      tree = slots[0].component({ close() {} })
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    return tree
  }
  function dispose() {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
  return { render, dispose }
}

function textContent(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return `${node} `
  if (Array.isArray(node)) return node.map(textContent).join('')
  if (node.type === 'style') return ''
  return textContent(node.children)
}

test('Settings section renders the Hermes inventory, roots, and diagnostics', async () => {
  const { render, dispose } = await loadSection()
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          cwd: 'D:/demo',
          projectRoot: 'D:/demo',
          hermesHome: 'C:/Users/demo/AppData/Local/hermes',
          configPath: 'C:/Users/demo/AppData/Local/hermes/config.yaml',
          configExists: true,
          configError: undefined,
          projectTrusted: true,
          roots: [
            { id: 'user-hermes', label: 'User Hermes skills', scope: 'user', path: 'C:/Users/demo/AppData/Local/hermes/skills', exists: true, source: 'hermes-user', rank: 420, tier: 1, skillCount: 2, visibleCount: 1 },
          ],
          skills: [
            { name: 'demo-skill', description: 'A demo skill.', category: 'research', path: 'C:/demo/skills/research/demo/SKILL.md', directory: 'C:/demo/skills/research/demo', relativePath: 'research/demo/SKILL.md', rootId: 'user-hermes', rootLabel: 'User Hermes skills', source: 'hermes-user', format: 'bundle', bytes: 2048, updatedAt: '2026-02-01T10:00:00.000Z', tags: ['demo'], platforms: [], environments: [], invocation: { modelInvocable: true, userInvocable: true }, valid: true, visible: true, hiddenReason: null },
            { name: 'windows-only', description: 'Hidden on this host.', category: 'research', path: 'C:/demo/skills/research/windows/SKILL.md', directory: 'C:/demo/skills/research/windows', relativePath: 'research/windows/SKILL.md', rootId: 'user-hermes', rootLabel: 'User Hermes skills', source: 'hermes-user', format: 'bundle', bytes: 1024, updatedAt: '2026-02-01T10:00:00.000Z', tags: [], platforms: ['linux'], environments: [], invocation: { modelInvocable: true, userInvocable: true }, valid: true, visible: false, hiddenReason: 'platform' },
          ],
          diagnostics: [{ severity: 'info', code: 'platform-mismatch', name: 'windows-only', message: 'platforms ["linux"] do not match win32' }],
          counts: { discovered: 2, visible: 1, hidden: 1, invalid: 0, ambiguous: 0 },
          truncated: false,
          complete: true,
        }
      },
    })
    const tree = await render()
    const text = textContent(tree)
    assert.match(text, /Hermes skill import/)
    assert.match(text, /demo-skill/)
    assert.match(text, /windows-only/)
    assert.match(text, /platform-mismatch/)
    assert.match(text, /User Hermes skills/)
    assert.match(text, /Read-only inventory/)
  } finally {
    globalThis.fetch = originalFetch
    dispose()
  }
})
