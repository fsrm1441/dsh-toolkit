import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizeConfig } from '../lib/config.js'
import { inspectHermesSkills } from '../lib/discovery.js'

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'hermes-skill-discovery-'))
  const home = join(root, 'hermes-home')
  const project = join(root, 'project')
  await mkdir(join(home, 'skills'), { recursive: true })
  await mkdir(project, { recursive: true })
  await writeFile(join(home, 'config.yaml'), 'skills:\n  disabled: []\n  external_dirs: []\n')
  return {
    root,
    home,
    project,
    async skill(relative, frontmatter, body = '# Skill\n\nBody.\n') {
      const path = join(home, 'skills', relative)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, `---\n${frontmatter}\n---\n\n${body}`)
    },
    async projectSkill(relative, frontmatter, body = '# Skill\n\nBody.\n') {
      const path = join(project, '.hermes', 'skills', relative)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, `---\n${frontmatter}\n---\n\n${body}`)
    },
    async write(relative, content) {
      const path = join(home, relative)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, content)
    },
    async cleanup() { await rm(root, { recursive: true, force: true }) },
  }
}

const configFor = (fixture, extra = {}) => normalizeConfig({
  hermesHome: fixture.home,
  projectRoot: fixture.project,
  watch: false,
  ...extra,
})

test('discovers nested bundles, flat files, and excludes support and archive directories', async () => {
  const fixture = await workspace()
  try {
    await fixture.skill('research/arxiv/SKILL.md', 'name: arxiv\ndescription: Search arXiv.\nmetadata:\n  hermes:\n    tags: [research]')
    await fixture.skill('research/arxiv/references/notes.md', 'name: should-not-load\ndescription: Reference.')
    await fixture.write('skills/research/arxiv/extra.md', '---\nname: extra-skill\ndescription: Bundle-local markdown.\n---\n')
    await fixture.write('skills/.archive/old/SKILL.md', '---\nname: old\ndescription: Old.\n---\n')
    await fixture.write('skills/README.md', '# Not a skill\n')
    await fixture.write('skills/flat-skill.md', '---\nname: flat-skill\ndescription: A flat skill.\n---\nFlat.\n')
    await fixture.projectSkill('legacy/SKILL.md', 'name: legacy\ndescription: Legacy project skill.')
    const inspected = await inspectHermesSkills(configFor(fixture), { cwd: fixture.project, platform: 'win32' })
    const names = inspected.skills.filter(entry => entry.visible).map(entry => entry.name).sort()
    assert.deepEqual(names, ['arxiv', 'flat-skill', 'legacy'])
    assert.ok(inspected.skills.every(entry => entry.name !== 'should-not-load'))
    assert.ok(inspected.skills.every(entry => entry.name !== 'extra-skill'))
    assert.ok(inspected.skills.every(entry => entry.name !== 'old'))
    const arxiv = inspected.skills.find(entry => entry.name === 'arxiv')
    assert.equal(arxiv.category, 'research')
    assert.equal(arxiv.format, 'bundle')
    assert.equal(inspected.roots.find(root => root.id === 'user-hermes').visibleCount, 2)
  } finally {
    await fixture.cleanup()
  }
})

test('hides platform, environment and disabled skills with diagnostics', async () => {
  const fixture = await workspace()
  try {
    await fixture.skill('mac-only/SKILL.md', 'name: mac-only\ndescription: Mac only.\nplatforms: [macos]')
    await fixture.skill('kanban-only/SKILL.md', 'name: kanban-only\ndescription: Kanban.\nenvironments: [kanban]')
    await fixture.skill('disabled-one/SKILL.md', 'name: disabled-one\ndescription: Disabled.')
    await fixture.skill('platform-off/SKILL.md', 'name: platform-off\ndescription: Disabled on Windows.')
    await writeFile(join(fixture.home, 'config.yaml'), 'skills:\n  disabled: [disabled-one]\n  platform_disabled:\n    windows: [platform-off]\n  external_dirs: []\n')
    const inspected = await inspectHermesSkills(configFor(fixture), {
      cwd: fixture.project,
      platform: 'win32',
      environment: {},
    })
    const byName = Object.fromEntries(inspected.skills.map(entry => [entry.name, entry]))
    assert.equal(byName['mac-only'].visible, false)
    assert.equal(byName['mac-only'].hiddenReason, 'platform')
    assert.equal(byName['kanban-only'].hiddenReason, 'environment')
    assert.equal(byName['disabled-one'].hiddenReason, 'disabled')
    assert.equal(byName['platform-off'].hiddenReason, 'disabled')
    assert.deepEqual(inspected.diagnostics.map(item => item.code).sort(), ['disabled-skill', 'disabled-skill', 'environment-mismatch', 'platform-mismatch'])
  } finally {
    await fixture.cleanup()
  }
})

test('project roots shadow user roots and same-tier duplicates stay ambiguous', async () => {
  const fixture = await workspace()
  try {
    await fixture.projectSkill('project/dup/SKILL.md', 'name: dup\ndescription: Project copy.')
    await fixture.skill('user/dup/SKILL.md', 'name: dup\ndescription: User copy.')
    await mkdir(join(fixture.project, '.agents', 'skills', 'two'), { recursive: true })
    await mkdir(join(fixture.project, '.hermes', 'skills', 'one', 'dup2'), { recursive: true })
    await writeFile(join(fixture.project, '.hermes', 'skills', 'one', 'dup2', 'SKILL.md'), '---\nname: dup2\ndescription: One.\n---\n')
    await writeFile(join(fixture.project, '.agents', 'skills', 'two', 'SKILL.md'), '---\nname: dup2\ndescription: Two.\n---\n')
    const inspected = await inspectHermesSkills(configFor(fixture), { cwd: fixture.project })
    const dup = inspected.skills.filter(entry => entry.name === 'dup')
    assert.equal(dup.find(entry => entry.visible)?.rootId, 'project-hermes')
    assert.equal(dup.find(entry => !entry.visible)?.hiddenReason, 'shadowed')
    const dup2 = inspected.skills.filter(entry => entry.name === 'dup2')
    assert.ok(dup2.every(entry => entry.hiddenReason === 'ambiguous'))
    assert.ok(inspected.diagnostics.some(item => item.code === 'ambiguous-name'))
  } finally {
    await fixture.cleanup()
  }
})

test('reads external dirs from Hermes config and skips an untrusted project when required', async () => {
  const fixture = await workspace()
  try {
    const external = join(fixture.home, 'shared-skills')
    await mkdir(join(external, 'external-one'), { recursive: true })
    await writeFile(join(external, 'external-one', 'SKILL.md'), '---\nname: external-one\ndescription: External.\n---\n')
    await writeFile(join(fixture.home, 'config.yaml'), 'skills:\n  external_dirs:\n    - shared-skills\n  trusted_project_dirs: []\n')
    const inspected = await inspectHermesSkills(configFor(fixture, { requireProjectTrust: true }), { cwd: fixture.project })
    assert.equal(inspected.roots.find(root => root.id === 'external-hermes-1')?.path, external)
    assert.ok(inspected.roots.some(root => root.id === 'external-hermes-1' && root.exists))
    assert.ok(inspected.roots.every(root => root.scope !== 'project'))
    assert.ok(inspected.diagnostics.some(item => item.code === 'untrusted-project'))
    assert.ok(inspected.skills.some(entry => entry.name === 'external-one' && entry.visible))
  } finally {
    await fixture.cleanup()
  }
})

test('reports oversized files and truncates at maxSkills', async () => {
  const fixture = await workspace()
  try {
    await fixture.write('skills/big/SKILL.md', '---\nname: big\ndescription: Big.\n---\n' + 'x'.repeat(5000))
    for (let index = 0; index < 3; index += 1) {
      await fixture.skill(`small-${index}/SKILL.md`, `name: small-${index}\ndescription: Small ${index}.`)
    }
    const inspected = await inspectHermesSkills(configFor(fixture, { maxSkillBytes: 4096, maxSkills: 2 }), { cwd: fixture.project })
    assert.ok(inspected.skills.some(entry => entry.name === undefined && entry.hiddenReason === 'invalid'))
    assert.equal(inspected.skills.filter(entry => entry.visible).length, 2)
    assert.ok(inspected.truncated)
    assert.ok(inspected.diagnostics.some(item => item.code === 'file-too-large'))
    assert.ok(inspected.diagnostics.some(item => item.code === 'skill-limit'))
  } finally {
    await fixture.cleanup()
  }
})

