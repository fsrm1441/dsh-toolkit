/**
 * A deliberately small YAML subset parser.
 *
 * Hermes writes ordinary YAML frontmatter, but the DSH host does not expose a
 * YAML package to local bundles. This parser covers the shapes Hermes skills
 * actually use: indentation-based mappings and sequences, nested
 * `metadata.hermes` blocks, flow lists/maps, quoted and plain scalars, and
 * literal/folded block scalars. It is not a general YAML implementation and
 * rejects anchors, aliases and multi-document streams instead of guessing.
 *
 * @module @local/dsh-hermes-skill/lib/yaml
 */

/** Error thrown when the YAML subset is malformed. */
export class YamlSyntaxError extends Error {
  /**
   * @param {string} message
   * @param {number} [line]
   */
  constructor(message, line) {
    super(line === undefined ? message : `${message} (line ${line})`)
    this.name = 'YamlSyntaxError'
    this.line = line
  }
}

/**
 * Parse a YAML document using the supported subset.
 * @param {string} source
 * @returns {unknown}
 */
export function parseYaml(source) {
  if (typeof source !== 'string') throw new TypeError('YAML source must be a string')
  return new Parser(source).parse()
}

class Parser {
  /** @param {string} source */
  constructor(source) {
    const normalized = String(source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    this.endsWithNewline = normalized.endsWith('\n')
    this.lines = prepareLines(normalized)
    this.i = 0
  }

  parse() {
    this.skipBlank()
    if (this.eof()) return null
    const first = this.current()
    const value = this.parseBlock(first.indent)
    this.skipBlank()
    if (!this.eof()) this.fail('unexpected content after the document', this.current())
    return value
  }

  current() {
    return this.lines[this.i]
  }

  eof() {
    return this.i >= this.lines.length
  }

  skipBlank() {
    while (!this.eof() && this.current().blank) this.i += 1
  }

  /** Return the next non-blank line without consuming it. */
  peekSignificant() {
    let index = this.i
    while (index < this.lines.length && this.lines[index].blank) index += 1
    return index < this.lines.length ? { ...this.lines[index], index } : undefined
  }

  parseBlock(indent) {
    this.skipBlank()
    const line = this.current()
    if (line === undefined || line.indent < indent) return null
    if (line.indent > indent) this.fail('unexpected indentation', line)
    if (isSequenceLine(line.text)) return this.parseSequence(indent)
    return this.parseMapping(indent)
  }

  parseMapping(indent) {
    const result = {}
    while (true) {
      this.skipBlank()
      const line = this.current()
      if (line === undefined || line.indent < indent) break
      if (line.indent > indent) this.fail('unexpected indentation in mapping', line)
      if (isSequenceLine(line.text)) break

      const pair = parseKeyValue(line.text, line.lineNo)
      this.i += 1
      result[pair.key] = this.parseValueAfterKey(pair.value, indent, line)
    }
    return result
  }

  /** Parse the value that follows a `key:` token at `parentIndent`. */
  parseValueAfterKey(rawValue, parentIndent, line) {
    if (rawValue === '') {
      const next = this.peekSignificant()
      if (next !== undefined && next.indent > parentIndent) return this.parseBlock(next.indent)
      return null
    }

    if (isBlockScalarHeader(rawValue)) return this.parseBlockScalar(parentIndent, rawValue, line)

    const value = parseFlowScalar(rawValue, line.lineNo)
    // YAML folds a plain multi-line scalar into one space-separated string.
    if (isPlainScalarToken(rawValue)) {
      let folded = value
      while (true) {
        const next = this.peekSignificant()
        if (next === undefined || next.indent <= parentIndent) break
        if (isSequenceLine(next.text) || tryParseKeyValue(next.text) !== undefined) break
        folded = `${folded === null ? '' : String(folded)} ${next.text.trim()}`
        this.i = next.index + 1
      }
      return folded
    }
    return value
  }

  parseSequence(indent) {
    const result = []
    while (true) {
      this.skipBlank()
      const line = this.current()
      if (line === undefined || line.indent < indent) break
      if (line.indent > indent) this.fail('unexpected indentation in sequence', line)
      if (!isSequenceLine(line.text)) break

      const rest = line.text.slice(1).trimStart()
      if (rest === '') {
        this.i += 1
        const next = this.peekSignificant()
        result.push(next !== undefined && next.indent > indent ? this.parseBlock(next.indent) : null)
        continue
      }

      // The first character of a `- key: value` item starts at this column.
      const itemIndent = indent + (line.text.length - rest.length)
      this.i += 1

      if (tryParseKeyValue(rest) !== undefined) {
        const pair = parseKeyValue(rest, line.lineNo)
        const item = {}
        item[pair.key] = this.parseValueAfterKey(pair.value, itemIndent, line)
        const next = this.peekSignificant()
        if (next !== undefined && next.indent === itemIndent
          && !isSequenceLine(next.text) && tryParseKeyValue(next.text) !== undefined) {
          Object.assign(item, this.parseMapping(itemIndent))
        }
        result.push(item)
        continue
      }

      if (isBlockScalarHeader(rest)) {
        result.push(this.parseBlockScalar(indent, rest, line))
        continue
      }

      let value = parseFlowScalar(rest, line.lineNo)
      if (isPlainScalarToken(rest)) {
        while (true) {
          const next = this.peekSignificant()
          if (next === undefined || next.indent <= indent) break
          if (isSequenceLine(next.text) || tryParseKeyValue(next.text) !== undefined) break
          value = `${value === null ? '' : String(value)} ${next.text.trim()}`
          this.i = next.index + 1
        }
      }
      result.push(value)
    }
    return result
  }

  parseBlockScalar(parentIndent, header, line) {
    const { style, chomp, explicitIndent } = parseBlockScalarHeader(header, line.lineNo)
    const collected = []
    let contentIndent = explicitIndent === undefined ? undefined : parentIndent + explicitIndent
    let index = this.i

    while (index < this.lines.length) {
      const candidate = this.lines[index]
      if (candidate.raw.trim() === '') {
        collected.push('')
        index += 1
        continue
      }
      if (candidate.indent <= parentIndent) break
      if (contentIndent === undefined) contentIndent = candidate.indent
      if (candidate.indent < contentIndent) break
      collected.push(candidate.raw.slice(contentIndent))
      index += 1
    }
    const hadTrailingBreak = index < this.lines.length || this.endsWithNewline
    this.i = index

    // Leading blank lines before the first content line are indentation noise.
    while (collected.length > 0 && collected[0] === '') collected.shift()

    let text
    if (style === '|') {
      text = collected.join('\n')
    } else {
      text = ''
      for (const entry of collected) {
        if (entry === '') {
          text += '\n'
        } else {
          if (text !== '' && !text.endsWith('\n')) text += ' '
          text += entry
        }
      }
    }

    if (chomp === 'strip') return text.replace(/\n+$/, '')
    if (chomp === 'clip') return text === '' ? '' : `${text.replace(/\n+$/, '')}${hadTrailingBreak ? '\n' : ''}`
    return text
  }

  fail(message, line) {
    throw new YamlSyntaxError(message, line?.lineNo)
  }
}

function prepareLines(source) {
  const normalized = String(source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  return normalized.split('\n').map((raw, offset) => {
    let indent = 0
    while (indent < raw.length && raw[indent] === ' ') indent += 1
    if (raw[indent] === '\t') {
      throw new YamlSyntaxError('tabs are not supported for indentation', offset + 1)
    }
    const body = raw.slice(indent)
    const text = stripComment(body).trimEnd()
    return {
      raw,
      indent,
      text,
      lineNo: offset + 1,
      blank: text.trim() === '',
    }
  })
}

function stripComment(text) {
  let quote
  let escaped = false
  let depth = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quote === '"') {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quote = undefined
      continue
    }
    if (quote === "'") {
      if (character === "'" && text[index + 1] === "'") index += 1
      else if (character === "'") quote = undefined
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (character === '[' || character === '{') depth += 1
    else if (character === ']' || character === '}') depth = Math.max(0, depth - 1)
    else if (character === '#' && depth === 0 && (index === 0 || /\s/.test(text[index - 1]))) {
      return text.slice(0, index)
    }
  }
  return text
}

function isSequenceLine(text) {
  return text === '-' || text.startsWith('- ')
}

/** Return a parsed `key: value` pair, or undefined when `text` is not a pair. */
function tryParseKeyValue(text) {
  try {
    return parseKeyValue(text)
  } catch {
    return undefined
  }
}

function parseKeyValue(text, lineNo) {
  let quote
  let escaped = false
  let depth = 0
  let colon = -1
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quote === '"') {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quote = undefined
      continue
    }
    if (quote === "'") {
      if (character === "'" && text[index + 1] === "'") index += 1
      else if (character === "'") quote = undefined
      continue
    }
    if (character === '"' || character === "'") {
      quote = character
      continue
    }
    if (character === '[' || character === '{') depth += 1
    else if (character === ']' || character === '}') depth = Math.max(0, depth - 1)
    else if (character === ':' && depth === 0) {
      const next = text[index + 1]
      if (next === undefined || /\s/.test(next)) {
        colon = index
        break
      }
    }
  }
  if (colon < 0) throw new YamlSyntaxError('expected "key: value"', lineNo)
  const rawKey = text.slice(0, colon).trim()
  if (rawKey === '') throw new YamlSyntaxError('mapping key must not be empty', lineNo)
  const key = rawKey.startsWith('"') || rawKey.startsWith("'")
    ? parseQuoted(rawKey, lineNo)
    : rawKey
  return { key: String(key), value: text.slice(colon + 1).trimStart() }
}

function isBlockScalarHeader(value) {
  return /^[|>](?:[1-9]?[+-]?|[+-]?[1-9]?)\s*$/.test(value)
}

function parseBlockScalarHeader(value, lineNo) {
  const style = value[0]
  let chomp = 'clip'
  let explicitIndent
  for (const character of value.slice(1).trim()) {
    if (character === '+' || character === '-') chomp = character === '+' ? 'keep' : 'strip'
    else if (/[1-9]/.test(character) && explicitIndent === undefined) explicitIndent = Number(character)
    else throw new YamlSyntaxError(`unsupported block scalar header "${value}"`, lineNo)
  }
  return { style, chomp, explicitIndent }
}

function parseFlowScalar(text, lineNo) {
  const trimmed = text.trim()
  if (trimmed === '') return null
  if (trimmed.startsWith('[')) return parseFlowSequence(trimmed, lineNo)
  if (trimmed.startsWith('{')) return parseFlowMapping(trimmed, lineNo)
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) return parseQuoted(trimmed, lineNo)
  if (trimmed.startsWith('*')) return trimmed // aliases are intentionally unsupported
  if (trimmed.startsWith('&') || trimmed.startsWith('!')) {
    const remainder = trimmed.replace(/^[&!][^\s]*\s*/, '')
    return remainder === '' ? null : parseFlowScalar(remainder, lineNo)
  }
  if (trimmed.startsWith('|') || trimmed.startsWith('>')) {
    throw new YamlSyntaxError('block scalar must start on its own line', lineNo)
  }
  const lower = trimmed.toLowerCase()
  if (lower === 'null' || trimmed === '~') return null
  if (['true', 'yes', 'on'].includes(lower)) return true
  if (['false', 'no', 'off'].includes(lower)) return false
  if (/^[+-]?0x[0-9a-f]+$/i.test(trimmed)) return Number.parseInt(trimmed, 16)
  if (/^[+-]?0o[0-7]+$/i.test(trimmed)) return Number.parseInt(trimmed.replace(/0o/i, ''), 8)
  if (/^[+-]?(?:0|[1-9]\d*)$/.test(trimmed)) return Number(trimmed)
  if (/^[+-]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return Number(trimmed)
  return trimmed
}

function parseFlowSequence(text, lineNo) {
  const inner = parseDelimited(text, '[', ']', lineNo)
  const parts = splitTopLevel(inner, ',')
  const result = []
  for (const part of parts) {
    if (part.trim() === '') continue
    result.push(parseFlowScalar(part, lineNo))
  }
  return result
}

function parseFlowMapping(text, lineNo) {
  const inner = parseDelimited(text, '{', '}', lineNo)
  const result = {}
  for (const part of splitTopLevel(inner, ',')) {
    if (part.trim() === '') continue
    const pair = parseKeyValue(part.trim(), lineNo)
    result[pair.key] = parseFlowScalar(pair.value, lineNo)
  }
  return result
}

function parseDelimited(text, open, close, lineNo) {
  if (!text.startsWith(open) || !text.endsWith(close)) {
    throw new YamlSyntaxError(`expected ${open}...${close}`, lineNo)
  }
  const inner = text.slice(1, -1)
  let quote
  let escaped = false
  let depth = 0
  for (let index = 0; index < inner.length; index += 1) {
    const character = inner[index]
    if (quote === '"') {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quote = undefined
      continue
    }
    if (quote === "'") {
      if (character === "'" && inner[index + 1] === "'") index += 1
      else if (character === "'") quote = undefined
      continue
    }
    if (character === '"' || character === "'") quote = character
    else if (character === '[' || character === '{') depth += 1
    else if (character === ']' || character === '}') depth -= 1
    if (depth < 0) throw new YamlSyntaxError('unbalanced flow collection', lineNo)
  }
  if (quote !== undefined || depth !== 0) throw new YamlSyntaxError('unbalanced flow collection', lineNo)
  return inner
}

function splitTopLevel(text, delimiter) {
  const parts = []
  let start = 0
  let quote
  let escaped = false
  let depth = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quote === '"') {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quote = undefined
      continue
    }
    if (quote === "'") {
      if (character === "'" && text[index + 1] === "'") index += 1
      else if (character === "'") quote = undefined
      continue
    }
    if (character === '"' || character === "'") quote = character
    else if (character === '[' || character === '{') depth += 1
    else if (character === ']' || character === '}') depth -= 1
    else if (character === delimiter && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function parseQuoted(text, lineNo) {
  const quote = text[0]
  if (quote !== '"' && quote !== "'") throw new YamlSyntaxError('expected a quoted scalar', lineNo)
  let result = ''
  let index = 1
  while (index < text.length) {
    const character = text[index]
    if (quote === "'") {
      if (character === "'") {
        if (text[index + 1] === "'") {
          result += "'"
          index += 2
          continue
        }
        index += 1
        break
      }
      result += character
      index += 1
      continue
    }
    if (character === '"') {
      index += 1
      break
    }
    if (character !== '\\') {
      result += character
      index += 1
      continue
    }
    const escape = text[index + 1]
    if (escape === undefined) throw new YamlSyntaxError('unterminated escape sequence', lineNo)
    const simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0', a: '\x07', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' }
    if (Object.hasOwn(simple, escape)) {
      result += simple[escape]
      index += 2
      continue
    }
    if (escape === 'x' || escape === 'u' || escape === 'U') {
      const length = escape === 'x' ? 2 : escape === 'u' ? 4 : 8
      const digits = text.slice(index + 2, index + 2 + length)
      if (!new RegExp(`^[0-9a-fA-F]{${length}}$`).test(digits)) {
        throw new YamlSyntaxError(`invalid \\${escape} escape`, lineNo)
      }
      result += String.fromCodePoint(Number.parseInt(digits, 16))
      index += 2 + length
      continue
    }
    // Unknown escapes are kept literally rather than dropping data.
    result += escape
    index += 2
  }
  if (text.slice(index).trim() !== '') throw new YamlSyntaxError('unexpected content after quoted scalar', lineNo)
  return result
}

function isPlainScalarToken(value) {
  const trimmed = value.trim()
  if (trimmed === '') return false
  if (/^['"[{&*!|>]/.test(trimmed)) return false
  return true
}
