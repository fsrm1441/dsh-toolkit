import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { apply } from '../index.js'

const dshSkillPackage = findDshSkillPackage()

test('registers with the real DSH skill registry when the host packages are present', { skip: dshSkillPackage === undefined }, async () => {
  const { Context } = await import(pathToFileURL(join(dshSkillPackage, '..', 'cordis', 'lib', 'index.js')).href)
  const { default: SkillRegistry } = await import(pathToFileURL(join(dshSkillPackage, 'lib', 'index.js')).href)

  const root = await mkdtemp(join(tmpdir(), 'hermes-skill-real-registry-'))
  try {
    const home = join(root, 'home')
    const project = join(root, 'project')
    await mkdir(join(home, 'skills', 'research', 'demo'), { recursive: true })
    await mkdir(project, { recursive: true })
    await writeFile(join(home, 'config.yaml'), 'skills:\n  disabled: []\n')
    await writeFile(join(home, 'skills', 'research', 'demo', 'SKILL.md'), '---\nname: real-demo\ndescription: Real registry demo.\n---\n\n# Demo\n\nBody.\n')

    const ctx = new Context()
    new SkillRegistry(ctx)
    apply(ctx, { watch: false, projectRoot: project, hermesHome: home })

    const listed = await ctx.skills.list({ cwd: project })
    assert.deepEqual(listed.map(skill => skill.name), ['real-demo'])
    assert.equal(listed[0].provider, 'hermes')
    assert.equal(listed[0].source, 'hermes-user')
    const loaded = await ctx.skills.get('real-demo', { cwd: project })
    assert.equal(loaded.name, 'real-demo')
    assert.match(loaded.content, /Body\./)
    const snapshot = await ctx.skills.snapshot({ cwd: project })
    assert.equal(snapshot.complete, true)
    await ctx.fiber.dispose?.()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

function findDshSkillPackage() {
  if (process.env.DSH_SKILL_PACKAGE !== undefined) {
    return existsSync(join(process.env.DSH_SKILL_PACKAGE, 'lib', 'index.js')) ? process.env.DSH_SKILL_PACKAGE : undefined
  }
  const execDirectory = dirname(process.execPath)
  const candidates = [
    join(execDirectory, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai'),
    join(execDirectory, 'node_modules', '@deepseek-ai'),
    join(process.env.APPDATA ?? '', 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai'),
  ]
  for (const root of candidates) {
    const skill = join(root, 'dsh-skill')
    if (existsSync(join(skill, 'lib', 'index.js')) && existsSync(join(root, 'cordis', 'lib', 'index.js'))) return skill
  }
  return undefined
}
