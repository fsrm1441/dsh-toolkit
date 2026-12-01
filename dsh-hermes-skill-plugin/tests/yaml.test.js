import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseYaml, YamlSyntaxError } from '../lib/yaml.js'

test('parses nested Hermes metadata and lists of mappings', () => {
  const parsed = parseYaml(`name: hermes-agent
description: "Use, configure, theme, extend, and orchestrate Hermes Agent."
version: 3.2.0
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [hermes, setup, "multi-agent"]
    related_skills: [claude-code, codex]
    config:
      - key: my.setting
        description: What this setting controls
        default: "sensible-default"
        prompt: Setting prompt
required_environment_variables:
  - name: MY_API_KEY
    prompt: Enter your API key
    optional: true
`)
  assert.equal(parsed.name, 'hermes-agent')
  assert.equal(parsed.version, '3.2.0')
  assert.deepEqual(parsed.platforms, ['linux', 'macos', 'windows'])
  assert.deepEqual(parsed.metadata.hermes.tags, ['hermes', 'setup', 'multi-agent'])
  assert.equal(parsed.metadata.hermes.config[0].key, 'my.setting')
  assert.equal(parsed.required_environment_variables[0].optional, true)
})

test('parses quoted scalars, comments, booleans, null and numbers', () => {
  const parsed = parseYaml(`plain: a value with # not a comment
quoted: "a # hash and a \\"quote\\""
single: 'it''s fine'
boolean: yes
disabled: OFF
nothing: ~
count: 42
ratio: 1.5
url: https://example.com/path#fragment
`)
  assert.equal(parsed.plain, 'a value with')
  assert.equal(parsed.quoted, 'a # hash and a "quote"')
  assert.equal(parsed.single, "it's fine")
  assert.equal(parsed.boolean, true)
  assert.equal(parsed.disabled, false)
  assert.equal(parsed.nothing, null)
  assert.equal(parsed.count, 42)
  assert.equal(parsed.ratio, 1.5)
  assert.equal(parsed.url, 'https://example.com/path#fragment')
})

test('parses literal and folded block scalars', () => {
  const parsed = parseYaml(`literal: |
  line one
  line two
folded: >-
  line one
  line two
keep: |+
  line
`)
  assert.equal(parsed.literal, 'line one\nline two\n')
  assert.equal(parsed.folded, 'line one line two')
  assert.equal(parsed.keep, 'line\n')
})

test('folds a continuation line of a plain scalar', () => {
  assert.deepEqual(parseYaml('description: first line\n  second line\nnext: value\n'), {
    description: 'first line second line',
    next: 'value',
  })
})

test('accepts flow mappings and nested flow sequences', () => {
  assert.deepEqual(parseYaml('value: {a: 1, b: [x, y], c: "z"}\n'), {
    value: { a: 1, b: ['x', 'y'], c: 'z' },
  })
})

test('rejects malformed and tab-indented documents', () => {
  assert.throws(() => parseYaml('a:\n\tb: c\n'), YamlSyntaxError)
  assert.throws(() => parseYaml('name: [unterminated\n'), YamlSyntaxError)
  assert.throws(() => parseYaml('name hermes-agent\n'), YamlSyntaxError)
})

const hermesHomeForCorpus = process.env.HERMES_HOME ?? join(process.env.LOCALAPPDATA ?? '', 'hermes')
const corpusRoots = [
  join(hermesHomeForCorpus, 'skills'),
  join(hermesHomeForCorpus, 'hermes-agent', 'optional-skills'),
]

test('parses every installed Hermes skill frontmatter when available', { skip: !corpusRoots.some(root => existsSync(root)) }, async () => {
  const roots = corpusRoots
  let checked = 0
  const excluded = new Set(['.git', '.github', '.hub', '.archive', '.curator_backups', '.locks', 'node_modules', 'venv', '.venv'])
  for (const root of roots) {
    const stack = [root]
    while (stack.length > 0) {
      const directory = stack.pop()
      let entries
      try { entries = await readdir(directory, { withFileTypes: true }) } catch { continue }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!excluded.has(entry.name)) stack.push(join(directory, entry.name))
          continue
        }
        if (entry.name !== 'SKILL.md') continue
        const text = (await readFile(join(directory, entry.name), 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
        if (!text.startsWith('---')) continue
        const close = text.indexOf('\n---', 3)
        if (close < 0) continue
        const parsed = parseYaml(text.slice(3, close).replace(/^\n/, ''))
        assert.equal(typeof parsed, 'object')
        checked += 1
      }
    }
  }
  assert.ok(checked > 0)
})
