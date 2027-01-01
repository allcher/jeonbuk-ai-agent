// Reads the everyday part of PowerShell 5.1 into a tree. Anything else throws, and is then asked about.
export class Unread extends Error {}
const stop = () => {
  throw new Unread()
}
const singles = /['\u2018-\u201b]/
const doubles = /["\u201c-\u201e]/
const quotes = /['"\u2018-\u201e]/
const escapes = { n: '\n', t: '\t', r: '\r', 0: '\0', '"': '"', $: '$', '`': '`', "'": "'" }
const binary =
  /^-(?:(?:[ci]?(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|notcontains|in|notin|replace|split))|and|or|xor|join|f|is|isnot|as)(?![\w-])/i
// PowerShell takes every letter into a name, so '$i월' is one name.
const named = /[\p{L}\p{N}_{(]/u
const loops = /^(?:foreach|for|while|if|try|do|switch|function|filter|param|begin|process|end)$/i

export function parseShell(text) {
  let at = 0
  const rest = () => text.slice(at)
  const peek = (shape) => shape.exec(rest())?.[0]
  function take(shape) {
    const found = peek(shape)
    at += found?.length ?? 0
    return found
  }
  function expect(char) {
    space(true)
    if (text[at] !== char) {
      stop()
    }
    at++
  }
  function space(lines = false) {
    for (;;) {
      const before = at
      take(lines ? /^\s+/ : /^[^\S\r\n]+/)
      take(/^`\r?\n/)
      take(/^#[^\r\n]*/)
      if (at === before) {
        return
      }
    }
  }

  // '$name', '${name}' and '$( … )', wherever text can hold them.
  function variable() {
    if (take(/^\$\(/)) {
      return { type: 'run', body: statements(')') }
    }
    const name = take(/^\$(?:[\p{L}\p{N}_]+|\{[\p{L}\p{N}_]+\}|[?$^])/u)
    if (!name || /^:[\p{L}\p{N}_:]/u.test(rest())) {
      stop()
    }
    return { type: 'variable', name: name.replace(/[${}]/g, '').toLowerCase() || stop() }
  }
  function doubleQuoted(ends) {
    const parts = []
    let word = ''
    const keep = () => {
      if (word) {
        parts.push({ type: 'text', value: word })
      }
      word = ''
    }
    for (;;) {
      if (at >= text.length) {
        stop()
      }
      if (ends()) {
        break
      }
      const char = text[at]
      if (char === '`') {
        word += escapes[text[at + 1]] ?? stop()
        at += 2
      } else if (char === '$' && named.test(text[at + 1] ?? '')) {
        keep()
        parts.push(variable())
      } else {
        word += char
        at++
      }
    }
    keep()
    return parts.every((part) => part.type === 'text')
      ? { type: 'text', value: parts[0]?.value ?? '', quoted: true }
      : { type: 'join', parts, quoted: true }
  }
  function string() {
    const here = /^@(['"])[^\S\r\n]*\r?\n/.exec(rest())
    if (here) {
      at += here[0].length
      const ends = () => {
        const mark = new RegExp(`^\\r?\\n${here[1]}@`)
        return !!take(mark)
      }
      if (here[1] === '"') {
        return doubleQuoted(ends)
      }
      const start = at
      while (at < text.length && !peek(/^\r?\n'@/)) {
        at++
      }
      const value = text.slice(start, at)
      return take(/^\r?\n'@/) ? { type: 'text', value, quoted: true } : stop()
    }
    const mark = text[at++]
    // PowerShell also reads curly quotes as quotes, which hides where a text ends.
    if (mark === "'") {
      let value = ''
      for (;;) {
        const part = take(/^[^'\u2018-\u201b]+/) ?? ''
        value += part
        if (text.startsWith("''", at)) {
          value += "'"
          at += 2
        } else if (text[at] === "'") {
          at++
          return { type: 'text', value, quoted: true }
        } else {
          stop()
        }
      }
    }
    if (mark !== '"') {
      stop()
    }
    return doubleQuoted(() => {
      if (text.startsWith('""', at)) {
        stop()
      }
      if (text[at] !== '"' && doubles.test(text[at])) {
        stop()
      }
      return text[at] === '"' && !!++at
    })
  }

  function primary() {
    space()
    const char = text[at]
    let node
    if (char === '$') {
      node = variable()
    } else if (char === '@' && text[at + 1] === '(') {
      at += 2
      node = { type: 'array', body: statements(')') }
    } else if (char === '@' && text[at + 1] === '{') {
      at += 2
      node = table()
    } else if ((char && singles.test(char)) || (char && doubles.test(char)) || peek(/^@['"]/)) {
      node = string()
    } else if (char === '(') {
      at++
      node = { type: 'group', body: statements(')') }
      if (node.body.length !== 1) {
        stop()
      }
    } else if (char === '{') {
      at++
      node = { type: 'block', body: statements('}') }
    } else if (char === '[') {
      const name = /^\[([\w.]+)(\[\])?\]/.exec(rest())
      if (!name) {
        stop()
      }
      at += name[0].length
      const type = name[1].toLowerCase().replace(/^system\./, '')
      if (take(/^::/)) {
        const member = take(/^\w+/) ?? stop()
        node = { type: 'static', of: type, name: member.toLowerCase() }
        if (text[at] === '(') {
          at++
          node.args = values(')')
        }
      } else {
        return { type: 'cast', to: type, value: unary() }
      }
    } else {
      const number = take(/^\d+(?:\.\d+)?(?:[kmgt]b)?(?![\w가-힣])/i)
      if (!number) {
        stop()
      }
      return { type: 'text', value: number, number: true }
    }
    for (;;) {
      if (text[at] === '.' && /[\p{L}\p{N}_'"$(]/u.test(text[at + 1] ?? '')) {
        at++
        const name = take(/^[\p{L}_][\p{L}\p{N}_]*/u) ?? stop()
        node = { type: 'member', of: node, name: name.toLowerCase() }
        if (text[at] === '(') {
          at++
          node.args = values(')')
        }
      } else if (text[at] === '[') {
        at++
        const index = expression()
        expect(']')
        node = { type: 'item', of: node, index }
      } else {
        return node
      }
    }
  }
  function table() {
    const entries = []
    for (;;) {
      space(true)
      while (take(/^;/)) {
        space(true)
      }
      if (take(/^\}/)) {
        return { type: 'table', entries }
      }
      const key = quotes.test(text[at] ?? '')
        ? string()
        : { value: take(/^[\p{L}_][\p{L}\p{N}_]*/u) }
      if (key.value === undefined) {
        stop()
      }
      expect('=')
      space()
      entries.push({ key: key.value.toLowerCase(), value: statement() })
    }
  }
  function values(end) {
    const found = []
    space(true)
    if (text[at] === end) {
      at++
      return found
    }
    for (;;) {
      space(true)
      found.push(expression(true))
      space(true)
      if (text[at] === ',') {
        at++
      } else {
        expect(end)
        return found
      }
    }
  }
  function unary() {
    space()
    const mark = take(/^(?:!|-not(?![\w-])|-(?=[\s\d$(])|\+(?=[\s\d$(])|-(?:split|join)(?=[\s(]))/i)
    if (mark) {
      return { type: 'unary', op: mark.toLowerCase(), value: unary() }
    }
    const value = primary()
    // $i++
    if (value.type === 'variable' && peek(/^(?:\+\+|--)/)) {
      at += 2
      return { type: 'step', name: value.name }
    }
    return value
  }
  // Every operator is kept, but not its rank. The kinds of value do not depend on it.
  function expression(single = false) {
    const parts = [unary()]
    const ops = []
    for (;;) {
      space()
      let op = take(/^(?:\.\.|[*/%+]|-(?=[\s\d$(])|,)/) ?? take(binary)
      if (op === ',' && single) {
        at--
        op = undefined
      }
      if (!op) {
        break
      }
      ops.push(op.toLowerCase())
      space(true)
      parts.push(unary())
    }
    return ops.length ? { type: 'operation', ops, parts } : parts[0]
  }

  function word() {
    // A bare word such as 자료/3월.txt, or one with $name inside.
    const parts = []
    for (;;) {
      const char = text[at]
      if (char === undefined || /[\s;|&(){},<>]/.test(char)) {
        break
      }
      if (char === '$') {
        parts.push(named.test(text[at + 1] ?? '') ? variable() : stop())
      } else if (char === '`' || (quotes.test(char) && !/['"]/.test(char))) {
        stop()
      } else if (/['"]/.test(char)) {
        parts.push(string())
      } else {
        parts.push({ type: 'text', value: take(/^[^\s;|&(){},<>$`'"\u2018-\u201e]+/) })
      }
    }
    if (!parts.length || (text[at] === '(' && parts.at(-1).type !== 'text')) {
      stop()
    }
    return parts.length === 1 ? parts[0] : { type: 'join', parts }
  }
  function argument() {
    const char = text[at]
    if (quotes.test(char) || /^[({]$/.test(char) || peek(/^@[({'"]/)) {
      const value = primary()
      // "a"b is two arguments in PowerShell. Rather not guess.
      return /[\s;|&(){},<>]/.test(text[at] ?? ' ') ? value : stop()
    }
    if (char === '@') {
      stop()
    }
    if (char === '$') {
      const start = at
      let value
      try {
        value = primary()
      } catch (error) {
        if (!(error instanceof Unread)) {
          throw error
        }
      }
      if (value && /[\s;|&(){},<>]/.test(text[at] ?? ' ')) {
        return value
      }
      at = start
    }
    return word()
  }
  function command() {
    const start = at
    const name = take(/^[^\s;|&(){},<>$`'"=\u2018-\u201e]+/) ?? stop()
    if (loops.test(name) || /^[.&]$/.test(name) || /^[#@]/.test(name)) {
      stop()
    }
    const node = { type: 'command', name, args: [], redirects: [] }
    for (;;) {
      const gap = at
      space()
      const char = text[at]
      if (char === undefined || /[;|)}\r\n]/.test(char)) {
        node.text = text.slice(start, gap)
        return node
      }
      if (take(/^[2-6*]>&1(?=[\s;|)}]|$)/)) {
        continue
      }
      if (gap === at && !/[<>]/.test(char)) {
        stop()
      }
      if (take(/^(?:[1-6*])?>{1,2}/)) {
        space()
        node.redirects.push(argument())
        continue
      }
      const flag = /^-([a-z]\w*)(:)?(?=[\s;|)},'"$(]|$|(?<=:))/i.exec(rest())
      if (flag) {
        at += flag[0].length
        node.args.push({ flag: flag[1].toLowerCase(), text: flag[0] })
        if (!flag[2]) {
          continue
        }
        node.args.at(-1).tight = true
        space()
      }
      const list = [argument()]
      for (;;) {
        const here = at
        space()
        if (text[at] !== ',') {
          at = here
          break
        }
        at++
        space(true)
        list.push(argument())
      }
      node.args.push({ list })
    }
  }
  function block() {
    expect('{')
    return statements('}')
  }
  function condition() {
    expect('(')
    const node = statements(')')
    return node.length === 1 ? node[0] : stop()
  }
  function statement() {
    space()
    const key = peek(/^[a-z]+(?=\s*[({])/i)?.toLowerCase()
    if (key === 'if') {
      const branches = []
      let last
      for (;;) {
        take(/^(?:else)?\s*if/i)
        branches.push({ test: condition(), body: block() })
        const here = at
        space(true)
        if (peek(/^elseif\b/i)) {
          continue
        }
        if (take(/^else\b/i)) {
          space(true)
          if (peek(/^if\b/i)) {
            continue
          }
          last = block()
        } else {
          at = here
        }
        return { type: 'if', branches, last }
      }
    }
    if (key === 'foreach') {
      take(/^foreach/i)
      expect('(')
      space(true)
      const each = variable()
      space()
      if (each.type !== 'variable' || !take(/^in\b/i)) {
        stop()
      }
      const of = statement()
      expect(')')
      return { type: 'foreach', name: each.name, of, body: block() }
    }
    if (key === 'while') {
      take(/^while/i)
      return { type: 'loop', parts: [condition()], body: block() }
    }
    if (key === 'for') {
      take(/^for/i)
      expect('(')
      const first = statement()
      expect(';')
      const test = statement()
      expect(';')
      const next = statement()
      expect(')')
      return { type: 'loop', first, parts: [test, next], body: block() }
    }
    if (key === 'try') {
      take(/^try/i)
      const bodies = [block()]
      for (;;) {
        const here = at
        space(true)
        if (!take(/^(?:catch|finally)\b/i)) {
          at = here
          return bodies.length > 1 ? { type: 'try', bodies } : stop()
        }
        bodies.push(block())
      }
    }
    const target = /^(\[[\w.]+\]\s*)?\$([\p{L}\p{N}_]+)\s*(\+|-|\*|\/)?=(?!=)/u.exec(rest())
    if (target) {
      at += target[0].length
      space(true)
      return {
        type: 'set',
        name: target[2].toLowerCase(),
        op: target[3],
        cast: target[1]?.trim().slice(1, -1).toLowerCase(),
        value: statement()
      }
    }
    const console =
      /^(?:\[(?:System\.)?Console\]::(?:Output|Input)Encoding\s*=\s*)+(?=\[(?:System\.)?Text\.Encoding\]::UTF8)/i
    take(console)
    return pipeline()
  }
  function pipeline() {
    const stages = []
    for (;;) {
      space(stages.length > 0)
      const char = text[at] ?? stop()
      const starts = /[\d$(@[!{]/.test(char) || quotes.test(char) || peek(/^-(?:not|join|split)\b/i)
      const stage = starts && !peek(/^\d+[^\s\d.,|;)}*+/%-]/) ? expression() : command()
      if (stages.length && stage.type !== 'command') {
        stop()
      }
      const node = stage
      if (stage.type !== 'command') {
        space()
        node.redirects = []
        while (take(/^>{1,2}/)) {
          space()
          node.redirects.push(argument())
          space()
        }
      }
      stages.push(node)
      space()
      if (text[at] !== '|') {
        break
      }
      if (text[at + 1] === '|') {
        stop()
      }
      at++
    }
    return { type: 'pipeline', stages }
  }
  function statements(end) {
    const found = []
    for (;;) {
      space(true)
      while (take(/^;/)) {
        space(true)
      }
      if (text[at] === end || (end === undefined && at >= text.length)) {
        at++
        return found
      }
      if (at >= text.length) {
        stop()
      }
      const node = statement()
      found.push(node)
      const line = at
      space()
      const char = text[at]
      const closed = ['if', 'foreach', 'loop', 'try'].includes(node.type)
      if (char !== undefined && char !== end && !/[;\r\n]/.test(char) && !closed) {
        at = line
        stop()
      }
    }
  }
  return statements(undefined)
}
