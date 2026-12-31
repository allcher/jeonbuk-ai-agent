// Finds what a script would write to, without running it. Anything unclear is reported as unknown.
const overwriting = [
  'open',
  'FileIO',
  'ZipFile',
  'write_text',
  'write_bytes',
  'writeFileSync',
  'writeFile',
  'createWriteStream',
  'openSync',
  'copyFileSync',
  'copyFile',
  'cpSync',
  'cp'
]
const always = [
  'truncate',
  'truncateSync',
  'ftruncate',
  'ftruncateSync',
  'extractall',
  'symlink',
  'symlinkSync',
  'link',
  'linkSync',
  'symlink_to',
  'hardlink_to',
  'getattr',
  '__getattribute__',
  '__dict__',
  '__import__',
  '__builtins__',
  'builtins',
  'globals',
  'locals',
  'vars',
  'attrgetter',
  'methodcaller',
  'binding',
  'Function',
  'Reflect',
  'constructor'
]
const names = new Set([...overwriting, ...always])
// Ordinary words too, so only a call counts.
const everyday = new Set(['open', 'link', 'cp', 'vars', 'locals', 'binding'])
const safeFlag = /^(?:r|rs|a|as|ax|a\+|wx|wx\+)$/
const inText = new RegExp(`(?<![\\w$])(?:${[...names].join('|')})\\s*\\(`, 'g')
const tokenShape =
  /(?:\b[rbuf]{1,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?''')|(?:\b[rbuf]{1,2})?(?:"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*')|[\p{L}_$][\p{L}\p{N}_$]*|\d+(?:\.\d+)?|\*\*|\S/giu
const quoted = /^([rbuf]{0,2})("""|'''|"|')([\s\S]*)\2$/i
const pairs = { ')': '(', ']': '[', '}': '{' }

function closing(tokens, start) {
  let depth = 0
  for (let i = start; i < tokens.length; i++) {
    if ('([{'.includes(tokens[i])) {
      depth++
    } else if (')]}'.includes(tokens[i]) && --depth === 0) {
      return i
    }
  }
  return -1
}
function opening(tokens, end) {
  let depth = 0
  for (let i = end; i >= 0; i--) {
    if (pairs[tokens[i]]) {
      depth++
    } else if ('([{'.includes(tokens[i]) && --depth === 0) {
      return i
    }
  }
  return -1
}
function argumentsOf(tokens, start) {
  const end = closing(tokens, start)
  if (end === -1) {
    return
  }
  const args = []
  let from = start + 1
  let depth = 0
  for (let i = start + 1; i <= end; i++) {
    if (i === end || (depth === 0 && tokens[i] === ',')) {
      if (i > from) {
        args.push(tokens.slice(from, i))
      }
      from = i + 1
    } else if ('([{'.includes(tokens[i])) {
      depth++
    } else if (')]}'.includes(tokens[i])) {
      depth--
    }
  }
  return args
}

// '*' stands for a counter value, which can never hold a folder separator.
export function codeWrites(text, python) {
  const targets = []
  let unknown = false
  const found = [...text.matchAll(tokenShape)]
  const tokens = found.map((match) => match[0])
  const newLine = (i) =>
    /[\r\n]/.test(text.slice(found[i - 1].index + tokens[i - 1].length, found[i].index))
  const values = new Map()
  const fileModules = new Set(['fs', 'promises'])
  const counters = new Set()
  for (const [i, token] of tokens.entries()) {
    if (python && token === 'for' && tokens[i + 2] === 'in' && tokens[i + 3] === 'range') {
      counters.add(tokens[i + 1])
    }
    if (token === 'require' && /fs/.test(tokens[i + 2]) && tokens[i - 1] === '=') {
      fileModules.add(tokens[i - 2])
    }
    if (token === 'from' && /^['"](?:node:)?fs/.test(tokens[i + 1] ?? '')) {
      fileModules.add(tokens[i - 1])
    }
    if (!/^[\p{L}_$]/u.test(token)) {
      continue
    }
    const next = tokens[i + 1]
    const equals = tokens[i + 2] === '='
    if (next === '=' && !['=', '>'].includes(tokens[i + 2])) {
      // Assigned twice, in a tuple or through an object, means the value is not known here.
      const plain = !values.has(token) && !['.', ',', '='].includes(tokens[i - 1])
      values.set(token, plain ? i + 2 : undefined)
    } else if (
      (equals && next && ':+-*/%|&?'.includes(next)) ||
      (next === '=' && tokens[i + 2] === '>') ||
      (['for', 'as', 'lambda'].includes(tokens[i - 1]) && !counters.has(token)) ||
      (tokens[i - 2] === 'for' && ['let', 'var', 'const'].includes(tokens[i - 1]))
    ) {
      values.set(token, undefined)
    }
    if (['def', 'function', 'lambda'].includes(token)) {
      for (let at = i + 1; at < tokens.length && ![')', ':'].includes(tokens[at]); at++) {
        values.set(tokens[at], undefined)
      }
    }
  }
  for (const [i, token] of tokens.entries()) {
    if (token === ')' && tokens[i + 1] === '=' && tokens[i + 2] === '>') {
      tokens.slice(opening(tokens, i) + 1, i).forEach((name) => values.set(name, undefined))
    }
  }
  function literal(token) {
    const match = quoted.exec(token ?? '')
    if (!match) {
      return
    }
    const [, prefix, , body] = match
    if (/r/i.test(prefix)) {
      return /f/i.test(prefix) ? undefined : body
    }
    const plain = body.replaceAll('\\\\', '/')
    if (python ? /\\[^\p{L}]|\\[a-z]/iu.test(plain) : plain.includes('\\')) {
      return
    }
    if (!/f/i.test(prefix)) {
      return plain
    }
    let clear = true
    const filled = plain.replace(/\{([^{}]*)\}/g, (_, inside) => {
      const name = /^\s*(\w+)\s*(?:[+-]\s*\d+\s*)?(?::0?\d*d?)?$/.exec(inside)?.[1]
      clear &&= counters.has(name) && !values.has(name)
      return '*'
    })
    return clear ? filled : undefined
  }
  function expressionEnd(start) {
    let i = start
    while (i < tokens.length && ![',', ';', ')', ']', '}', '#'].includes(tokens[i])) {
      if (tokens[i] === '/' && tokens[i + 1] === '/' && !python) {
        break
      }
      if ('([{'.includes(tokens[i])) {
        i = closing(tokens, i)
        if (i === -1) {
          return tokens.length
        }
      }
      i++
      if (i < tokens.length && newLine(i) && /^[\p{L}\d_$'"@]/u.test(tokens[i])) {
        break
      }
    }
    return i
  }
  function pathOf(part, depth = 0) {
    if (!part?.length || depth > 6) {
      return
    }
    if (part.length === 1) {
      const value = literal(part[0])
      if (value !== undefined) {
        return value
      }
      const at = values.get(part[0])
      return at === undefined ? undefined : pathOf(tokens.slice(at, expressionEnd(at)), depth + 1)
    }
    const callAt = part.indexOf('(')
    const callee = part.slice(0, callAt).join('')
    if (callAt > 0 && closing(part, callAt) === part.length - 1) {
      const joining = /^(?:(?:pathlib\.)?Path|(?:os\.)?path\.join)$/.test(callee)
      const items = joining && argumentsOf(part, callAt).map((x) => pathOf(x, depth + 1))
      return items && items.length && items.every((x) => x !== undefined)
        ? items.join('/')
        : undefined
    }
    if (python) {
      const slash = part.lastIndexOf('/')
      const left = slash > 0 && pathOf(part.slice(0, slash), depth + 1)
      const right = slash > 0 && pathOf(part.slice(slash + 1), depth + 1)
      return left && right ? `${left}/${right}` : undefined
    }
  }
  // The object before '.name(': an identifier or a call such as Path('가.txt').
  function receiver(dot) {
    let start = dot - 1
    if (tokens[start] === ')') {
      start = opening(tokens, start)
      if (start === -1) {
        return []
      }
      if (/^[\p{L}_$]/u.test(tokens[start - 1] ?? '')) {
        start--
      } else {
        return tokens.slice(start + 1, dot - 1)
      }
      while (tokens[start - 1] === '.') {
        start -= 2
      }
    } else if (tokens[start - 1] === '.') {
      return []
    }
    return tokens.slice(Math.max(0, start), dot)
  }
  function write(part) {
    const path = pathOf(part)
    if (path === undefined || path === '') {
      unknown = true
    } else {
      targets.push(path)
    }
  }
  function byMode(mode, path) {
    const value = mode && literal(mode.length === 1 ? mode[0] : undefined)
    if (mode && value === undefined) {
      unknown = true
    } else if (mode && /[w+]/.test(value) && !value.includes('x')) {
      write(path)
    }
  }
  // import { writeFileSync } from 'fs' and const { writeFileSync } = require('fs') only name it.
  function onlyNamed(i) {
    if (python) {
      let at = i - 1
      while (tokens[at] === ',' || /^\w+$/.test(tokens[at] ?? '')) {
        if (tokens[at] === 'import') {
          return tokens[i + 1] !== 'as'
        }
        at--
      }
      return false
    }
    if (!['{', ','].includes(tokens[i - 1]) || !['}', ','].includes(tokens[i + 1])) {
      return false
    }
    const end = tokens.indexOf('}', i)
    return tokens[end + 1] === 'from' || (tokens[end + 1] === '=' && tokens[end + 2] === 'require')
  }
  let calls = 0
  for (const [i, token] of tokens.entries()) {
    const value = quoted.exec(token)?.[3]
    if (value !== undefined) {
      if (
        (names.has(value) && !everyday.has(value)) ||
        (/^flags?$/.test(value) &&
          tokens[i + 1] === ':' &&
          !safeFlag.test(literal(tokens[i + 2]) ?? ''))
      ) {
        unknown = true
      }
      continue
    }
    // fs['write' + 'File'](…) hides the name.
    if (
      (token === ']' && tokens[i + 1] === '(') ||
      (token === '[' &&
        (fileModules.has(tokens[i - 1]) ||
          (tokens[i - 1] === ')' && tokens[opening(tokens, i - 1) - 1] === 'require')))
    ) {
      unknown = true
    }
    if (
      /^flags?$/.test(token) &&
      tokens[i + 1] === ':' &&
      !safeFlag.test(literal(tokens[i + 2]) ?? '')
    ) {
      unknown = true
    }
    // Path.replace(target) overwrites. Replacing text always takes two values.
    if (token === 'replace') {
      const given = tokens[i + 1] === '(' ? (argumentsOf(tokens, i + 1) ?? []) : undefined
      if (
        given
          ? tokens[i - 1] !== '.' || (given.length < 2 && given[0]?.[1] !== '=')
          : tokens[i - 1] === '.'
      ) {
        unknown = true
      }
      continue
    }
    if (!names.has(token)) {
      continue
    }
    if (tokens[i + 1] !== '(') {
      const variable = everyday.has(token) && token !== 'open'
      if (!variable && !onlyNamed(i)) {
        unknown = true
      }
      continue
    }
    calls++
    const args = argumentsOf(tokens, i + 1)
    if (always.includes(token) || !args) {
      unknown = true
      continue
    }
    const options = new Map()
    const plain = []
    for (const arg of args) {
      if (python && arg[1] === '=' && arg[2] !== '=') {
        options.set(arg[0], arg.slice(2))
      } else if (['*', '**', '.'].includes(arg[0])) {
        unknown = true
      } else {
        plain.push(arg)
      }
    }
    const dotted = tokens[i - 1] === '.'
    const owner = dotted ? tokens[i - 2] : undefined
    if (token === 'write_text' || token === 'write_bytes') {
      write(dotted ? receiver(i - 1) : undefined)
    } else if (['open', 'openSync', 'FileIO', 'ZipFile'].includes(token)) {
      const method = python && token === 'open' && dotted && owner !== 'io'
      if (owner === 'os') {
        unknown = true
      } else if (method && (!plain[0] || /^[rwaxbt+]{1,4}$/.test(literal(plain[0][0]) ?? 'r'))) {
        byMode(options.get('mode') ?? plain[0], receiver(i - 1))
      } else {
        byMode(
          options.get('mode') ?? plain[1],
          options.get('file') ?? options.get('name') ?? plain[0]
        )
      }
    } else if (['copyFileSync', 'copyFile', 'cpSync', 'cp'].includes(token)) {
      write(plain[1])
    } else {
      const set = plain.slice(1).find((arg) => arg[0] === '{' && arg.includes('flag', 1))
      const flags = plain.slice(1).find((arg) => arg[0] === '{' && arg.includes('flags', 1))
      const at = set ? set.indexOf('flag') : flags?.indexOf('flags')
      const flag = (set ?? flags)?.[at + 1] === ':' ? literal((set ?? flags)[at + 2]) : undefined
      if (!/^(?:as?|wx)$/.test(flag ?? '')) {
        write(plain[0])
      }
    }
  }
  // A quote we misread could hide a call. Then the counts differ.
  if ((text.match(inText)?.length ?? 0) !== calls) {
    unknown = true
  }
  return { targets: [...new Set(targets)], unknown }
}
