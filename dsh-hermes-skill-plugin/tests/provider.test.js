import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, HERMES_COMPATIBILITY_NOTE, STATUS_PATH } from '../index.js'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'hermes-skill-provider-'))
  const home = join(root, 'home')
  const project = join(root, 'project')
  await mkdir(join(home, 'skills', 'research', 'demo'), { recursive: true })
  await mkdir(project, { recursive: true })
  await writeFile(join(home, 'config.yaml'), 'skills:\n  disabled: []\n')
  await writeFile(join(home, 'skills', 'research', 'demo', 'SKILL.md'), `---
name: demo-skill
description: A demo skill.
metadata:
  hermes:
    tags: [demo]
---

# Demo

Follow the steps.
`)
  return { root, home, project, cleanup: () => rm(root, { recursive: true, force: true }) }
}

function mockContext() {
  const routes = []
  const listeners = new Map()
  let provider
  let invalidations = 0
  const abort = new AbortController()
  const ctx = {
    logger: { warn() {} },
    skills: {
      registerProvider(factory) {
        provider = factory({ signal: abort.signal, invalidate() { invalidations += 1 } })
        return () => {}
      },
    },
    effect(fn) { return fn() },
    inject(_services, callback) {
      callback({
        effect(fn) { return fn() },
        connection: { fetch: { register(route) { routes.push(route); return () => {} } } },
      })
    },
    on(event, listener) { listeners.set(event, listener); return () => {} },
  }
  return {
    ctx,
    routes,
    listeners,
    get provider() { return provider },
    get invalidations() { return invalidations },
    abort,
  }
}

test('apply registers the provider and a read-only status route', async () => {
  const workspace = await fixture()
  try {
    const mock = mockContext()
    apply(mock.ctx, { hermesHome: workspace.home, projectRoot: workspace.project, watch: false })
    assert.equal(mock.provider.name, 'hermes')
    assert.equal(mock.routes.length, 1)
    assert.equal(mock.routes[0].path, STATUS_PATH)
    assert.deepEqual(mock.routes[0].methods, ['GET'])
    assert.equal(mock.routes[0].requestBody, 'buffered')

    const response = await mock.routes[0].fetch(new Request(`http://localhost${STATUS_PATH}?cwd=${encodeURIComponent(workspace.project)}`))
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control'), /no-store/)
    const body = await response.json()
    assert.equal(body.counts.visible, 1)
    assert.equal(body.skills[0].name, 'demo-skill')
  } finally {
    await workspace.cleanup()
  }
})

test('provider lists and loads a Hermes skill body with the compatibility note', async () => {
  const workspace = await fixture()
  try {
    const mock = mockContext()
    apply(mock.ctx, { hermesHome: workspace.home, projectRoot: workspace.project, watch: false })
    const listed = await mock.provider.list({ cwd: workspace.project })
    assert.equal(listed.length, 1)
    assert.equal(listed[0].name, 'demo-skill')
    assert.equal(listed[0].source, 'hermes-user')
    assert.deepEqual(listed[0].metadata.hermes.tags, ['demo'])

    const loaded = await mock.provider.get(listed[0], { cwd: workspace.project })
    assert.equal(loaded.name, 'demo-skill')
    assert.ok(loaded.content.startsWith(HERMES_COMPATIBILITY_NOTE))
    assert.match(loaded.content, /Follow the steps/)
    assert.equal(loaded.resourceBase.kind, 'directory')

    await unlink(join(workspace.home, 'skills', 'research', 'demo', 'SKILL.md'))
    assert.equal(await mock.provider.get(listed[0], { cwd: workspace.project }), undefined)
  } finally {
    await workspace.cleanup()
  }
})

test('first-party write hints invalidate the provider', async () => {
  const workspace = await fixture()
  try {
    const mock = mockContext()
    apply(mock.ctx, { hermesHome: workspace.home, projectRoot: workspace.project, watch: false })
    await mock.provider.list({ cwd: workspace.project })
    assert.equal(mock.invalidations, 0)
    const listener = mock.listeners.get('fs/observed')
    assert.equal(typeof listener, 'function')
    listener({ displayPath: join(workspace.home, 'skills', 'research', 'demo', 'SKILL.md') }, undefined, { name: 'write' })
    assert.equal(mock.invalidations, 1)
    listener({ displayPath: join(workspace.home, 'unrelated.txt') }, undefined, { name: 'write' })
    assert.equal(mock.invalidations, 1)
  } finally {
    await workspace.cleanup()
  }
})

test('invalid skills are skipped with diagnostics instead of breaking the catalog', async () => {
  const workspace = await fixture()
  try {
    await mkdir(join(workspace.home, 'skills', 'broken'), { recursive: true })
    await writeFile(join(workspace.home, 'skills', 'broken', 'SKILL.md'), '---\nname: Broken_Name\ndescription: Bad.\n---\n')
    const mock = mockContext()
    apply(mock.ctx, { hermesHome: workspace.home, projectRoot: workspace.project, watch: false })
    const listed = await mock.provider.list({ cwd: workspace.project })
    assert.deepEqual(listed.map(skill => skill.name), ['demo-skill'])
    assert.ok(mock.provider.diagnostics().some(item => item.code === 'invalid-name'))
  } finally {
    await workspace.cleanup()
  }
})
