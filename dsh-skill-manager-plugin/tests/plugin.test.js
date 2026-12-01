import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, DELETE_PATH, GET_PATH, SAVE_PATH, STATUS_PATH, normalizeConfig } from '../index.js'

function mockContext() {
  const routes = []
  let tool
  return {
    routes,
    get tool() { return tool },
    ctx: {
      tools: {
        register(candidate) {
          tool = candidate
          return () => {}
        },
      },
      effect(effect) { return effect() },
      inject(_services, callback) {
        callback({
          effect(effect) { return effect() },
          connection: {
            fetch: {
              register(route) {
                routes.push(route)
                return () => {}
              },
            },
          },
        })
      },
    },
  }
}

function route(routes, path) {
  const found = routes.find(candidate => candidate.path === path)
  assert.ok(found, `missing route ${path}`)
  return found
}

test('apply registers the agent tool and four Settings routes', () => {
  const mock = mockContext()
  apply(mock.ctx, {})
  assert.equal(mock.tool.name, 'skill_manage')
  assert.deepEqual(mock.tool.parameters.properties.action.enum, ['list', 'get', 'create', 'update', 'patch', 'delete'])
  assert.deepEqual(mock.routes.map(item => item.path), [STATUS_PATH, GET_PATH, SAVE_PATH, DELETE_PATH])
  assert.deepEqual(mock.routes.map(item => item.methods), [['GET'], ['GET'], ['POST'], ['POST']])
  // Every route states its body mode: an undefined mode makes the carrier
  // hand a GET a request stream instead of buffering an empty body.
  assert.deepEqual(mock.routes.map(item => item.requestBody), ['buffered', 'buffered', 'buffered', 'buffered'])
})

test('Settings routes create, read, list, and delete a skill', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-manager-api-'))
  try {
    const mock = mockContext()
    apply(mock.ctx, {
      projectRoot: root,
      dshHome: join(root, 'home'),
      agentsHome: join(root, 'agents'),
    })

    const save = await route(mock.routes, SAVE_PATH).fetch(new Request('http://localhost/api/skill-manager.save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        name: 'api-skill',
        description: 'Created through the route.',
        body: 'Follow these steps.',
        root: 'project-dsh',
        format: 'bundle',
      }),
    }))
    assert.equal(save.status, 200)
    const saved = await save.json()
    assert.equal(saved.skill.name, 'api-skill')

    const status = await route(mock.routes, STATUS_PATH).fetch(
      new Request(`http://localhost/api/skill-manager.status?cwd=${encodeURIComponent(root)}`),
    )
    assert.equal(status.status, 200)
    const listed = await status.json()
    assert.equal(listed.skills.length, 1)
    assert.equal(listed.skills[0].name, 'api-skill')

    const get = await route(mock.routes, GET_PATH).fetch(
      new Request(`http://localhost/api/skill-manager.get?name=api-skill&root=project-dsh&cwd=${encodeURIComponent(root)}`),
    )
    assert.equal(get.status, 200)
    assert.match((await get.json()).skill.body, /Follow these steps/)

    const denied = await route(mock.routes, DELETE_PATH).fetch(new Request('http://localhost/api/skill-manager.delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'api-skill', root: 'project-dsh' }),
    }))
    assert.equal(denied.status, 400)
    assert.match((await denied.json()).error, /confirm: true/)

    const deleted = await route(mock.routes, DELETE_PATH).fetch(new Request('http://localhost/api/skill-manager.delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'api-skill', root: 'project-dsh', confirm: true }),
    }))
    assert.equal(deleted.status, 200)
    assert.equal((await deleted.json()).deleted, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('agent tool lists and creates skills in the calling session cwd', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-manager-tool-'))
  try {
    const mock = mockContext()
    apply(mock.ctx, {
      projectRoot: root,
      dshHome: join(root, 'home'),
      agentsHome: join(root, 'agents'),
    })
    const created = await mock.tool.execute({
      action: 'create',
      name: 'tool-skill',
      description: 'Created by the tool.',
      body: 'Tool body.',
      root: 'project-dsh',
      format: 'flat',
    }, { signal: new AbortController().signal, agent: { session: { header: { cwd: root } } } })
    assert.equal(created.skill.name, 'tool-skill')
    const listed = await mock.tool.execute({ action: 'list' }, {
      signal: new AbortController().signal,
      agent: { session: { header: { cwd: root } } },
    })
    assert.equal(listed.skills.length, 1)
    assert.equal(listed.skills[0].name, 'tool-skill')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

async function loadSection() {
  // The section keeps its loaded listing in module state, so every test gets a
  // fresh module instance (Vite/Bun also serve query-suffixed module ids).
  const moduleUrl = new URL('../client.js', import.meta.url)
  moduleUrl.search = `test=${Math.random().toString(36).slice(2)}`

  const originalWindow = globalThis.window
  const store = new Map()
  let loaded
  globalThis.window = {
    __ModuleLoader__: { load(specification) { loaded = specification } },
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)) },
    },
  }
  try {
    // Fragment query: one module instance per test, so each fake window is used.
    await import(moduleUrl.href)
  } finally {
    // Keep the fake window installed: the component reads localStorage and the
    // loader resolve lazily, long after the module factory has run.
    globalThis.__restoreWindow = () => {
      if (originalWindow === undefined) delete globalThis.window
      else globalThis.window = originalWindow
    }
  }
  // A tiny React stand-in: hooks persist across renders so the section can
  // re-render itself after the listing request resolves, exactly like the app.
  const hooks = []
  const effects = new Map()
  let hookIndex = 0
  const React = {
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false),
    }),
    useState(value) {
      const index = hookIndex++
      if (hooks.length <= index) hooks.push(typeof value === 'function' ? value() : value)
      return [hooks[index], next => { hooks[index] = next }]
    },
    // The section memoizes the slot props in a ref; call the factory once.
    useRef: value => ({ current: typeof value === 'function' ? value() : value }),
    useEffect(effect, deps) {
      // Mimic React: run the effect after paint, once per dependency change.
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
  const t = key => (dictionaries.skillManager?.en?.[key] ?? key)
  const translate = { t }
  // The section loads the listing from an effect, so paint once, let the
  // request settle, and paint again the way a React re-render would.
  async function render(times = 2) {
    let tree
    for (let pass = 0; pass < times; pass += 1) {
      hookIndex = 0
      tree = slots[0].component({ ...translate, close() {} })
      // Drain the listing request before the next paint.
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    return tree
  }
  return { render, dispose: () => globalThis.__restoreWindow?.() }
}

function textContent(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return `${node} `
  if (Array.isArray(node)) return node.map(textContent).join('')
  // Skip <style> text so the assertion below reads rendered content only.
  if (node.type === 'style') return ''
  return textContent(node.children)
}

function findByClass(node, className, found = []) {
  if (node === null || node === undefined || node === false) return found
  if (typeof node === 'string' || typeof node === 'number') return found
  if (Array.isArray(node)) {
    for (const child of node) findByClass(child, className, found)
    return found
  }
  if (node.props?.className === className) found.push(node)
  findByClass(node.children, className, found)
  return found
}

function demoListing() {
  const skill = overrides => ({
    description: 'A demo skill.',
    invocation: { modelInvocable: true, userInvocable: true },
    scope: 'project',
    root: 'project-dsh',
    rootLabel: 'Project .dsh',
    path: 'D:/demo/.dsh/skills/demo/SKILL.md',
    format: 'bundle',
    editable: true,
    invalid: false,
    bytes: 2048,
    updatedAt: '2026-02-01T10:00:00.000Z',
    ...overrides,
  })
  return {
    workspace: { projectRoot: 'D:/demo' },
    roots: [
      { id: 'project-dsh', scope: 'project', label: 'Project .dsh', path: 'D:/demo/.dsh/skills', exists: true },
      { id: 'project-agents', scope: 'project', label: 'Project .agents', path: 'D:/demo/.agents/skills', exists: false },
      { id: 'user-dsh', scope: 'user', label: 'User .dsh', path: 'C:/Users/demo/.dsh/skills', exists: true },
      { id: 'user-agents', scope: 'user', label: 'User .agents', path: 'C:/Users/demo/.agents/skills', exists: true },
    ],
    skills: [
      skill({ name: 'alpha-skill', bytes: 512 }),
      skill({ name: 'release-checklist', scope: 'user', root: 'user-dsh', format: 'flat', bytes: 1200, invocation: { modelInvocable: true, userInvocable: false } }),
      skill({ name: 'shared-name', root: 'project-agents', bytes: 900, invocation: { modelInvocable: false, userInvocable: true } }),
      skill({ name: 'shared-name', scope: 'user', root: 'user-agents', format: 'flat', bytes: 300, invocation: { modelInvocable: false, userInvocable: false } }),
      skill({ name: 'broken-skill', root: 'project-agents', invalid: true, editable: false, error: 'missing YAML frontmatter', bytes: undefined, updatedAt: undefined }),
    ],
    diagnostics: [],
    truncated: false,
    complete: true,
  }
}

test('Settings section renders the overview, charts, and grouped cards', async () => {
  const { render, dispose } = await loadSection()
  const originalFetch = globalThis.fetch
  const requestedUrls = []
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url))
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(demoListing()),
      json: async () => demoListing(),
    }
  }
  try {
    const tree = await render()
    const text = textContent(tree)
    // The listing route must be addressed at the origin root: a relative
    // 'api/...' resolves against the document and misses the exact route.
    assert.deepEqual(requestedUrls.length > 0, true)
    assert.match(requestedUrls[0], /^\/api\/skill-manager\.status/)
    assert.match(text, /Overview/)
    assert.equal(findByClass(tree, 'dsm-tile').length, 6)
    assert.equal(findByClass(tree, 'dsm-chart').length, 3)
    assert.equal(findByClass(tree, 'dsm-bar').length, 3)
    assert.equal(findByClass(tree, 'dsm-group').length, 4)
    const cards = findByClass(tree, 'dsm-card')
    assert.equal(cards.length, 5)
    assert.equal(cards.filter(card => card.props['data-invalid'] === 'true').length, 1)
    assert.ok(cards.every(card => typeof card.props['aria-label'] === 'string' && card.props.role === 'button'))
    assert.ok(cards.some(card => card.props.title === 'D:/demo/.dsh/skills/demo/SKILL.md'))
    // Duplicate names are flagged in the card badges: one warning badge each.
    assert.equal(findByClass(tree, 'dsm-toggleBtn').length, 2)
    assert.match(text, /Duplicate name/)
    assert.match(text, /Total size/)
  } finally {
    globalThis.fetch = originalFetch
    dispose()
  }
})

test('Settings section keeps an empty listing free of charts', async () => {
  const { render, dispose } = await loadSection()
  const originalFetch = globalThis.fetch
  const empty = { ...demoListing(), skills: [] }
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(empty),
    json: async () => empty,
  })
  try {
    const tree = await render()
    assert.equal(findByClass(tree, 'dsm-tile').length, 0)
    assert.equal(findByClass(tree, 'dsm-chart').length, 0)
    assert.equal(findByClass(tree, 'dsm-card').length, 0)
    assert.match(textContent(tree), /No managed skills yet/)
  } finally {
    globalThis.fetch = originalFetch
    dispose()
  }
})

test('Settings section reports the server reason for a failed listing request', async () => {
  const { render, dispose } = await loadSection()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({
    ok: false,
    status: 400,
    text: async () => 'skill root could not be resolved',
    json: async () => { throw new Error('not json') },
  })
  try {
    const tree = await render()
    const text = textContent(tree)
    assert.match(text, /HTTP 400/)
    assert.match(text, /skill root could not be resolved/)
  } finally {
    globalThis.fetch = originalFetch
    dispose()
  }
})

test('client module registers dictionaries and the Settings section', async () => {
  const originalWindow = globalThis.window
  let loaded
  globalThis.window = {
    __ModuleLoader__: {
      load(specification) { loaded = specification },
    },
  }
  try {
    await import('../client.js')
    assert.equal(loaded.id, '@local/dsh-skill-manager')
    const app = loaded.factory(name => {
      if (name === 'react') {
        return {
          createElement: () => null,
          useState: value => [typeof value === 'function' ? value() : value, () => {}],
          useEffect: () => {},
        }
      }
      throw new Error(`unexpected require ${name}`)
    })
    assert.deepEqual(app.inject, ['slots', 'locale'])
    const dictionaries = []
    const slots = []
    const ctx = {
      effect(effect) { return effect() },
      locale: {
        bind() { return key => key },
        register(namespace, language, dictionary) {
          dictionaries.push({ namespace, language, keys: Object.keys(dictionary).length })
          return () => {}
        },
      },
      slots: {
        inject(_name, callback) { return callback() },
        register(specification, component) {
          slots.push({ specification, component })
          return () => {}
        },
      },
    }
    app.apply(ctx)
    assert.deepEqual(dictionaries.map(item => item.language), ['en', 'zh'])
    assert.ok(dictionaries.every(item => item.namespace === 'skillManager' && item.keys > 40))
    assert.equal(slots.length, 1)
    assert.equal(slots[0].specification.name, 'settings.section')
    assert.equal(slots[0].specification.id, 'skill-manager')
    assert.equal(typeof slots[0].component, 'function')
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})