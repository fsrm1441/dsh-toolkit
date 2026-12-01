import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  apply,
  createSkill,
  deleteSkill,
  getSkill,
  listSkills,
  normalizeConfig,
  parseSkillMarkdown,
  patchSkill,
  renderSkillMarkdown,
  splitFrontmatter,
  updateSkill,
  updateSkillMarkdown,
} from '../index.js'

async function temporaryConfig(overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-skill-manager-'))
  return {
    root,
    config: normalizeConfig({
      projectRoot: root,
      dshHome: join(root, 'home'),
      agentsHome: join(root, 'agents'),
      ...overrides,
    }),
  }
}

test('normalizeConfig fills defaults and rejects unsafe paths', () => {
  const defaults = normalizeConfig({})
  assert.equal(defaults.maxSkillBytes, 1024 * 1024)
  assert.equal(defaults.maxSkills, 500)
  assert.equal(defaults.defaultScope, 'project')
  assert.throws(() => normalizeConfig({ projectRoot: 'relative/path' }), /absolute path/)
  assert.throws(() => normalizeConfig({ dshHome: 'C:\\bad\0path' }), /unsupported character/)
})

test('parseSkillMarkdown reads quoted and block scalars plus invocation policy', () => {
  const text = [
    '---',
    'name: "release-checklist"',
    "description: 'Check every release step.'",
    'whenToUse: |',
    '  Before publishing a release.',
    '  Include the rollback plan.',
    'disable-model-invocation: no',
    'user-invocable: off',
    'metadata:',
    '  owner: platform',
    '---',
    '',
    '# Release checklist',
    '',
    'Do the work.',
  ].join('\n')
  const parsed = parseSkillMarkdown(text, 'SKILL.md')
  assert.equal(parsed.name, 'release-checklist')
  assert.equal(parsed.description, 'Check every release step.')
  assert.equal(parsed.whenToUse, 'Before publishing a release.\nInclude the rollback plan.')
  assert.deepEqual(parsed.invocation, { modelInvocable: true, userInvocable: false })
  assert.equal(parsed.body, '# Release checklist\n\nDo the work.')
  assert.equal(splitFrontmatter(text).frontmatter.includes('metadata:'), true)
})

test('parseSkillMarkdown defaults both invocation surfaces to true', () => {
  const parsed = parseSkillMarkdown('---\nname: defaults-demo\ndescription: Defaults.\n---\nbody')
  assert.deepEqual(parsed.invocation, { modelInvocable: true, userInvocable: true })
})

test('parseSkillMarkdown rejects invalid names and boolean spellings', () => {
  assert.throws(
    () => parseSkillMarkdown('---\nname: Bad_Name\ndescription: no\n---\nbody'),
    /kebab-case/,
  )
  assert.throws(
    () => parseSkillMarkdown('---\nname: okay\ndescription: no\nuser-invocable: maybe\n---\nbody'),
    /must be a boolean/,
  )
})

test('renderSkillMarkdown emits canonical frontmatter', () => {
  const content = renderSkillMarkdown({
    name: 'release-checklist',
    description: 'Check every release step.',
    whenToUse: 'Before publishing.',
    body: '# Steps\n\n1. Test.',
    modelInvocable: false,
    userInvocable: true,
  })
  assert.equal(content, [
    '---',
    'name: "release-checklist"',
    'description: "Check every release step."',
    'whenToUse: "Before publishing."',
    'disable-model-invocation: true',
    '---',
    '',
    '# Steps',
    '',
    '1. Test.',
    '',
  ].join('\n'))
})

test('updateSkillMarkdown preserves unrelated frontmatter fields', () => {
  const before = [
    '---',
    'name: "demo"',
    'description: "Old"',
    'metadata:',
    '  owner: platform',
    'user-invocable: false',
    '---',
    '',
    'Old body',
  ].join('\n')
  const after = updateSkillMarkdown(before, {
    description: 'New description',
    userInvocable: true,
  })
  assert.match(after, /metadata:\n  owner: platform/)
  assert.match(after, /description: "New description"/)
  assert.doesNotMatch(after, /user-invocable/)
  assert.match(after, /Old body/)
})

test('create, list, get, update, and delete a bundle skill', async () => {
  const { root, config } = await temporaryConfig()
  try {
    const created = await createSkill(config, {
      name: 'demo-skill',
      description: 'A demo skill.',
      whenToUse: 'When testing.',
      body: '# Demo\n\nFirst body.',
      scope: 'project',
      root: 'project-dsh',
      format: 'bundle',
    })
    const file = join(root, '.dsh', 'skills', 'demo-skill', 'SKILL.md')
    assert.equal(created.skill.path, file)
    assert.equal((await stat(file)).isFile(), true)
    assert.match(await readFile(file, 'utf8'), /First body/)

    const listed = await listSkills(config, { scope: 'project' })
    assert.equal(listed.skills.length, 1)
    assert.equal(listed.skills[0].name, 'demo-skill')
    assert.equal(listed.skills[0].format, 'bundle')
    assert.equal(listed.skills[0].invalid, false)

    const loaded = await getSkill(config, { name: 'demo-skill', root: 'project-dsh' })
    assert.equal(loaded.body, '# Demo\n\nFirst body.')

    const updated = await updateSkill(config, {
      name: 'demo-skill',
      root: 'project-dsh',
      description: 'Updated description.',
      body: '# Demo\n\nSecond body.',
    })
    assert.equal(updated.skill.description, 'Updated description.')
    assert.equal(updated.skill.whenToUse, 'When testing.')
    assert.match(await readFile(file, 'utf8'), /Second body/)

    const patched = await patchSkill(config, {
      name: 'demo-skill',
      root: 'project-dsh',
      oldText: 'Second body.',
      newText: 'Patched body.',
    })
    assert.equal(patched.replacements, 1)
    assert.match(await readFile(file, 'utf8'), /Patched body/)

    const deleted = await deleteSkill(config, {
      name: 'demo-skill',
      root: 'project-dsh',
      confirm: true,
    })
    assert.equal(deleted.deleted, true)
    await assert.rejects(stat(join(root, '.dsh', 'skills', 'demo-skill')), /ENOENT/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('create writes a flat user skill and rejects duplicate names', async () => {
  const { root, config } = await temporaryConfig()
  try {
    const created = await createSkill(config, {
      name: 'flat-demo',
      description: 'Flat file.',
      body: 'Use it.',
      scope: 'user',
      format: 'flat',
    })
    assert.equal(created.skill.root, 'user-dsh')
    assert.equal(created.skill.path, join(root, 'home', 'skills', 'flat-demo.md'))
    await assert.rejects(
      createSkill(config, {
        name: 'flat-demo',
        description: 'Duplicate.',
        body: 'Use it.',
        scope: 'user',
        format: 'flat',
      }),
      /already exists/,
    )
    const listing = await listSkills(config, { scope: 'user' })
    assert.equal(listing.skills.length, 1)
    assert.equal(listing.skills[0].root, 'user-dsh')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('ambiguous names require an explicit root', async () => {
  const { root, config } = await temporaryConfig()
  try {
    for (const rootId of ['project-dsh', 'project-agents']) {
      await createSkill(config, {
        name: 'shared-skill',
        description: `In ${rootId}.`,
        body: 'Body.',
        root: rootId,
        format: 'flat',
      })
    }
    await assert.rejects(
      getSkill(config, { name: 'shared-skill' }),
      /exists in multiple roots/,
    )
    const loaded = await getSkill(config, { name: 'shared-skill', root: 'project-agents' })
    assert.equal(loaded.description, 'In project-agents.')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('invalid skills are listed but cannot be edited, and delete needs confirmation', async () => {
  const { root, config } = await temporaryConfig()
  try {
    const directory = join(root, '.dsh', 'skills', 'broken-skill')
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'SKILL.md'), 'no frontmatter\n', 'utf8')
    const listing = await listSkills(config, { scope: 'project' })
    assert.equal(listing.skills.length, 1)
    assert.equal(listing.skills[0].invalid, true)
    assert.match(listing.skills[0].error, /frontmatter/)
    await assert.rejects(
      updateSkill(config, { name: 'broken-skill', root: 'project-dsh', description: 'Fixed' }),
      /invalid/,
    )
    await assert.rejects(
      deleteSkill(config, { name: 'broken-skill', root: 'project-dsh' }),
      /confirm: true/,
    )
    const deleted = await deleteSkill(config, { name: 'broken-skill', root: 'project-dsh', confirm: true })
    assert.equal(deleted.deleted, true)
    await assert.rejects(stat(directory), /ENOENT/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('patchSkill requires a unique match unless replaceAll is set', async () => {
  const { root, config } = await temporaryConfig()
  try {
    await createSkill(config, {
      name: 'patch-demo',
      description: 'Patch target.',
      body: 'alpha alpha',
      root: 'project-dsh',
      format: 'flat',
    })
    await assert.rejects(
      patchSkill(config, { name: 'patch-demo', root: 'project-dsh', oldText: 'alpha', newText: 'beta' }),
      /occurs 2 times/,
    )
    const patched = await patchSkill(config, {
      name: 'patch-demo',
      root: 'project-dsh',
      oldText: 'alpha',
      newText: 'beta',
      replaceAll: true,
    })
    assert.equal(patched.replacements, 2)
    assert.equal((await getSkill(config, { name: 'patch-demo', root: 'project-dsh' })).body, 'beta beta')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('name traversal is rejected before touching the filesystem', async () => {
  const { root, config } = await temporaryConfig()
  try {
    await assert.rejects(
      createSkill(config, {
        name: '../escape',
        description: 'Bad.',
        body: 'Bad.',
      }),
      /kebab-case/,
    )
    await assert.rejects(stat(join(root, 'escape')), /ENOENT/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})