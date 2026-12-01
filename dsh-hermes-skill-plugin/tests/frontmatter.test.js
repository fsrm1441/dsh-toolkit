import test from 'node:test'
import assert from 'node:assert/strict'
import {
  extractFrontmatter,
  HermesSkillError,
  matchesEnvironment,
  matchesPlatform,
  parseHermesSkill,
} from '../lib/frontmatter.js'

const location = (overrides = {}) => ({
  format: 'bundle',
  filePath: 'D:/hermes/skills/research/arxiv/SKILL.md',
  directory: 'D:/hermes/skills/research/arxiv',
  rootPath: 'D:/hermes/skills',
  relativePath: 'research/arxiv/SKILL.md',
  ...overrides,
})

const skill = (frontmatter, body = '# Title\n\nDo the thing.\n', overrides = {}) => `---
${frontmatter}
---

${body}`

test('extracts frontmatter and body, including a BOM and CRLF', () => {
  const split = extractFrontmatter('\uFEFF---\r\nname: demo\r\ndescription: Demo.\r\n---\r\n\r\nBody\r\n')
  assert.equal(split.found, true)
  assert.equal(split.yaml, 'name: demo\ndescription: Demo.')
  assert.equal(split.body.trim(), 'Body')
})

test('maps Hermes metadata onto DSH fields', () => {
  const parsed = parseHermesSkill(skill(`name: ascii-art
description: "ASCII art."
version: 4.0.0
author: 0xbyt4, Hermes Agent
license: MIT
dependencies: []
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [ASCII, Art]
    related_skills: [excalidraw]
    requires_toolsets: [web]
`), location({ format: 'bundle', relativePath: 'creative/ascii-art/SKILL.md', directory: 'D:/hermes/skills/creative/ascii-art', filePath: 'D:/hermes/skills/creative/ascii-art/SKILL.md' }))

  assert.equal(parsed.name, 'ascii-art')
  assert.equal(parsed.description, 'ASCII art.')
  assert.equal(parsed.category, 'creative')
  assert.deepEqual(parsed.tags, ['ASCII', 'Art'])
  assert.deepEqual(parsed.metadata.hermes.relatedSkills, ['excalidraw'])
  assert.deepEqual(parsed.metadata.hermes.requiresToolsets, ['web'])
  assert.equal(parsed.metadata.hermes.version, '4.0.0')
  assert.equal(parsed.invocation.modelInvocable, true)
  assert.equal(parsed.invocation.userInvocable, true)
  assert.match(parsed.body, /Do the thing/)
})

test('derives whenToUse from when_to_use or triggers and accepts invocation overrides', () => {
  const parsed = parseHermesSkill(skill(`name: demo
description: Demo.
when_to_use: [first, second]
user_invocable: false
disable-model-invocation: true
`), location())
  assert.equal(parsed.whenToUse, 'first; second')
  assert.deepEqual(parsed.invocation, { modelInvocable: false, userInvocable: false })
})

test('falls back to the directory name and first heading when fields are omitted', () => {
  const parsed = parseHermesSkill(skill('version: 1.0.0', '# Fallback title\n\nBody text.\n'), location({
    relativePath: 'fallback-skill/SKILL.md',
    directory: 'D:/hermes/skills/fallback-skill',
    filePath: 'D:/hermes/skills/fallback-skill/SKILL.md',
  }))
  assert.equal(parsed.name, 'fallback-skill')
  assert.equal(parsed.description, 'Fallback title')
  assert.equal(parsed.descriptionFallback, true)
})

test('rejects invalid names, missing descriptions and invalid invocation values', () => {
  assert.throws(
    () => parseHermesSkill(skill('name: Bad_Name\ndescription: Demo.'), location()),
    error => error instanceof HermesSkillError && error.code === 'invalid-name',
  )
  assert.throws(
    () => parseHermesSkill('---\nname: demo\ndescription: ""\n---\n\n', location()),
    error => error instanceof HermesSkillError && error.code === 'missing-description',
  )
  assert.throws(
    () => parseHermesSkill(skill('name: demo\ndescription: Demo.\ndisable-model-invocation: maybe'), location()),
    error => error instanceof HermesSkillError && error.code === 'invalid-invocation',
  )
})

test('matches platform names the way Hermes does', () => {
  assert.equal(matchesPlatform([], 'win32'), true)
  assert.equal(matchesPlatform(['windows'], 'win32'), true)
  assert.equal(matchesPlatform(['macos', 'linux'], 'win32'), false)
  assert.equal(matchesPlatform(['freebsd'], 'linux'), false)
  assert.equal(matchesPlatform('all', 'linux'), true)
})

test('matches environment gates with fail-open unknown tags', () => {
  assert.equal(matchesEnvironment([], {}), true)
  assert.equal(matchesEnvironment(['unknown-tag'], {}), true)
  assert.equal(matchesEnvironment(['kanban'], {}), false)
  assert.equal(matchesEnvironment(['kanban'], { HERMES_KANBAN_TASK: '1' }), true)
})

