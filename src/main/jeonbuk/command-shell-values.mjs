import { resolve } from 'node:path'
import { commands, otherNames, programs, short } from './command-shell-commands.mjs'
import {
  Ask,
  content,
  unread,
  ask,
  none,
  bool,
  num,
  piece,
  hole,
  gap,
  file,
  date,
  here,
  data,
  made,
  unset,
  exact,
  numeric,
  each,
  join,
  written,
  dated,
  fileParts,
  member,
  cast,
  fixed
} from './command-shell-kinds.mjs'
import { parseShell, Unread } from './command-shell-parse.mjs'

// Follows what each value is, without running anything. A file's address may be written out, or hold
// a number, a date or a listed name. An address made by a calculation is never guessed: it is asked.
const fixedNames =
  /^(?:ps\w*|home|pwd|profile|input|args|matches|error|host|shellid|executioncontext|ofs|_|maximum\w*|this|sender|event\w*|null|true|false|\?|\^|\$)$/

const computerPlaces =
  /^(?:home|profile|host|ps(?:home|commandpath|scriptroot|cmdlet)|executioncontext|myinvocation)$/

export function followShell(text, start) {
  const places = []
  const natives = []
  const stack = []
  let vars = new Map()
  let item
  let cwd = start
  let depth = 0
  // A .ps1 file may leave the shell in another folder.
  let moved = false

  function place(value, base = cwd) {
    if (moved) {
      ask()
    }
    for (const one of each(value)) {
      if (one.k === 'data' || one.k === 'date' || one.k === 'object' || one.k === 'bool') {
        ask(one.k === 'data' ? one.why : content)
      }
      if (['none', 'file'].includes(one.k)) {
        continue
      }
      const text = one.k === 'cwd' ? '.' : (one.value ?? (one.empty ? gap : hole))
      // Looked at twice: once with every unknown end of a name there, and once with none.
      for (const path of new Set([text, text.replaceAll(gap, '') || text])) {
        const parts = path.replace(/^[a-z]:(?=[\\/])/i, '').split(/[\\/]/)
        if (
          !path ||
          path.startsWith('~') ||
          parts.some((name) => name.includes(':') || (/^[. ]{2,}$/.test(name) && name !== '..'))
        ) {
          ask()
        }
        places.push({ path: path.replace(/[\ue000\ue001]/g, '*'), cwd: base })
      }
    }
  }
  const run = (nodes) => join(nodes.map(evaluate))
  function assigned(node, found = []) {
    if (Array.isArray(node)) {
      node.forEach((one) => assigned(one, found))
    } else if (node && typeof node === 'object') {
      if (['set', 'step', 'foreach'].includes(node.type)) {
        found.push(node)
      }
      Object.values(node).forEach((one) => typeof one === 'object' && assigned(one, found))
    }
    return found
  }
  // A body may run many times, so what it changes is not known when it starts again.
  function repeat(parts, body) {
    if (++depth > 12) {
      ask()
    }
    const changes = assigned([parts, body])
    const names = new Set(changes.map((change) => change.name))
    for (const name of names) {
      const before = vars.get(name) ?? made
      const counts = changes
        .filter((change) => change.name === name)
        .every(
          (change) =>
            change.type === 'step' ||
            (change.op && change.value.stages?.length === 1 && numeric(quiet(change.value)))
        )
      vars.set(name, numeric(before) && counts ? num : made)
    }
    const from = cwd
    run(parts)
    const result = run(body)
    if (cwd !== from) {
      ask()
    }
    depth--
    return result
  }
  // Only the kind is wanted here, so nothing that was found is kept.
  function quiet(node) {
    const kept = [places.length, natives.length, new Map(vars)]
    try {
      return evaluate(node)
    } catch {
      return made
    } finally {
      places.length = kept[0]
      natives.length = kept[1]
      vars = kept[2]
    }
  }
  function either(ways) {
    const [before, from] = [vars, cwd]
    const ends = ways.map((way) => {
      vars = new Map(before)
      const value = way ? run(way) : none
      if (cwd !== from) {
        ask()
      }
      return { value, vars }
    })
    vars = new Map()
    for (const name of new Set(ends.flatMap((end) => [...end.vars.keys()]))) {
      const of = ends.map((end) => end.vars.get(name) ?? none)
      vars.set(name, join(of))
    }
    return join(ends.map((end) => end.value))
  }
  function block(node, input) {
    if (node?.type !== 'block') {
      ask()
    }
    const outer = item
    const items = input?.k === 'list' ? input.of : [input ?? data]
    const values = items.map((one) => {
      item = one.k === 'none' ? data : one
      return repeat([], node.body)
    })
    item = outer
    return join(values)
  }

  function command(node, input) {
    if (moved) {
      ask()
    }
    const lower = node.name.toLowerCase()
    const name = Object.hasOwn(short, lower) ? short[lower] : lower
    node.redirects.forEach((target) => place(evaluate(target)))
    if (
      programs.test(name.replace(/\.exe$/, '')) ||
      programs.test(name) ||
      /[\\/]|\.(?:[mc]?js|pyw?|ps1|bat|cmd)$/.test(name)
    ) {
      for (const { list } of node.args) {
        if (list?.some((one) => !['text'].includes(evaluate(one).k))) {
          ask()
        }
      }
      natives.push({ text: node.text, cwd })
      moved ||= name.endsWith('.ps1')
      return data
    }
    const rule = Object.hasOwn(commands, name) ? commands[name] : undefined
    if (!rule) {
      ask('실행할 프로그램의 내용을 확인할 수 없습니다')
    }
    const known = [
      ...rule.path,
      ...rule.value,
      ...rule.flags,
      'erroraction',
      'warningaction',
      'verbose'
    ]
    if (name === 'new-item' || name === 'mkdir') {
      known.push('name')
    }
    const given = new Map()
    const plain = []
    for (let i = 0; i < node.args.length; i++) {
      const arg = node.args[i]
      if (!arg.flag) {
        plain.push(arg.list)
        continue
      }
      const near = [...new Set(known.filter((key) => key.startsWith(arg.flag)))]
      const full =
        otherNames[arg.flag] ??
        { ea: 'erroraction', wa: 'warningaction' }[arg.flag] ??
        (known.includes(arg.flag) ? arg.flag : near.length === 1 ? near[0] : ask())
      if (!known.includes(full) || given.has(full)) {
        ask()
      }
      const flag = rule.flags.includes(full) || full === 'verbose'
      given.set(full, flag && !arg.tight ? [] : (node.args[++i]?.list ?? ask()))
    }
    if (rule.order[0] === '*') {
      given.set('*', plain.flat())
    } else {
      const order = rule.order.filter(
        (key) => !given.has(key) && !(key === 'path' && given.has('literalpath'))
      )
      plain.forEach((list, i) => given.set(order[i] ?? ask(), list))
    }
    const blocks = [...given].flatMap(([key, list]) =>
      list.filter((one) => one.type === 'block').map((one) => ({ key, one }))
    )
    const value = new Map()
    for (const [key, list] of given) {
      const plainOnes = list.filter((one) => one.type !== 'block')
      value.set(key, join(plainOnes.map((one) => evaluate(one, input))))
      if (rule.path.includes(key)) {
        if (plainOnes.length !== list.length) {
          ask()
        }
        place(value.get(key))
      }
    }
    if (name === 'foreach-object') {
      if (value.get('*')?.k !== 'none' || value.has('membername')) {
        const wanted = value.get('membername') ?? value.get('*')
        const from = input ?? data
        if (blocks.length || wanted.k !== 'text' || each(from).some((one) => one.k === 'object')) {
          ask()
        }
        const key = wanted.value.toLowerCase()
        return each(from)[0].k === 'file' && !Object.hasOwn(fileParts, key)
          ? ask()
          : member(from, key)
      }
      return join(blocks.map(({ one }) => block(one, input)))
    }
    for (const { one } of blocks) {
      block(one, input)
    }
    return finish(name, rule, value, input)
  }

  function finish(name, rule, value, input) {
    const from = rule.path
      .filter((key) => !key.startsWith('destination'))
      .map((key) => value.get(key))
      .find(Boolean)
    const writes = /^(?:set-content|add-content|out-file|tee-object|export-csv)$/.test(name)
    if (input && rule.path.length && !writes) {
      const searched = name === 'select-string'
      if (!from && !searched) {
        place(input)
      } else if (each(input).some((one) => ['object', 'data'].includes(one.k) && one.row)) {
        // A table's column may be named Path, and then fills that parameter.
        ask(content)
      }
    }
    if (name === 'new-item' || name === 'mkdir') {
      const type = value.get('itemtype') ?? value.get('type')
      if (type && !/^(?:f|file|d|directory)$/i.test(type.value ?? '')) {
        ask()
      }
      const child = value.get('name')
      if (child) {
        place(child)
        const parent = value.get('path')
        if (parent && each(child).some((one) => /[\\/]|^\.\.$/.test(one.value ?? ''))) {
          ask()
        }
      }
      return file
    }
    if (name === 'set-location' || name === 'push-location') {
      const target = value.get('path') ?? value.get('literalpath')
      if (target?.k !== 'text' || depth) {
        ask()
      }
      stack.push(name === 'push-location' ? cwd : undefined)
      cwd = resolve(cwd, target.value)
      return none
    }
    if (name === 'pop-location') {
      const back = stack.findLast(Boolean)
      if (!back || depth) {
        ask()
      }
      stack.length = 0
      cwd = back
      return none
    }
    if (name === 'get-date') {
      const style = value.get('uformat')
      if (style) {
        return /^(?:%[YymdHMSAaBb]|[^%\\/:.*?"<>|])+$/.test(style.value ?? '') &&
          /%/.test(style.value)
          ? piece
          : made
      }
      return value.has('format') ? dated(value.get('format')) : date
    }
    if (name === 'get-random') {
      return input ?? value.get('inputobject') ?? num
    }
    if (name === 'join-path') {
      const parts = [value.get('path') ?? ask(), value.get('childpath') ?? ask()]
      const plain = parts.map((part) => (part.k === 'cwd' ? exact('.') : part))
      return written([plain[0], exact('/'), plain[1]])
    }
    if (name === 'split-path') {
      return value.has('leaf') && ['file', 'text'].includes(value.get('path')?.k) ? piece : made
    }
    if (name === 'get-childitem' && value.has('name')) {
      return value.has('recurse') ? data : piece
    }
    if (name === 'write-output') {
      return value.get('inputobject') ?? value.get('*') ?? none
    }
    if (/^(?:sort|where)-object$|^get-unique$|^tee-object$/.test(name)) {
      return input ?? data
    }
    if (name === 'select-object') {
      const only = value.get('expandproperty')
      if (only) {
        return only.k === 'text' ? member(input ?? data, only.value.toLowerCase()) : ask()
      }
      const chosen = value.get('*')?.k !== 'none' || value.has('property')
      return chosen ? { ...data, row: true } : (input ?? data)
    }
    return /^(?:import-csv|convertfrom-)/.test(name) ? { ...data, row: true } : rule.result
  }

  function operation({ ops, parts }) {
    const values = parts.map((part) => evaluate(part))
    if (ops.every((op) => op === ',')) {
      return join(values)
    }
    if (ops.every((op) => /^[*/%+-]$|^\.\.$/.test(op))) {
      if (values.every(numeric)) {
        return num
      }
      if (ops.every((op) => op === '+') && values[0].k === 'list') {
        return join(values)
      }
      return values.every((value) => value.k === 'date' || numeric(value)) ? data : made
    }
    return ops.some((op) => /^-(?:[ci]?(?:replace|split)|join|f|as)$/.test(op))
      ? made
      : ops.some((op) => /match|like|eq|ne|gt|ge|lt|le/.test(op)) && values[0].k === 'data'
        ? data
        : bool
  }

  function evaluate(node, input) {
    switch (node.type) {
      case 'text':
        return exact(node.value, !!node.number)
      case 'join':
        return written(node.parts.map((part) => evaluate(part)))
      case 'variable': {
        if (node.name === '_' || node.name === 'psitem') {
          return item ?? ask()
        }
        const found = {
          true: bool,
          false: bool,
          null: none,
          pwd: here,
          '?': bool,
          psversiontable: data
        }
        if (Object.hasOwn(found, node.name)) {
          return found[node.name]
        }
        if (computerPlaces.test(node.name)) {
          return ask(unset.why)
        }
        // The shell itself never sets a Korean name, so one that was not set here holds nothing.
        return vars.get(node.name) ?? (/^\w+$/.test(node.name) ? unset : exact(''))
      }
      case 'run':
      case 'array':
      case 'group':
        return run(node.body)
      case 'block':
        // Kept for later use, where nothing here could follow it.
        return ask()
      case 'table':
        node.entries.forEach(({ value }) => {
          const inner = value.type === 'pipeline' && value.stages[0]
          if (inner?.type === 'block') {
            block(inner, input)
          } else {
            evaluate(value)
          }
        })
        return { ...data, row: true }
      case 'static':
        node.args?.forEach((arg) => evaluate(arg))
        return fixed(node)
      case 'cast':
        return cast(node.to, evaluate(node.value))
      case 'unary': {
        const value = evaluate(node.value)
        return /^[-+]$/.test(node.op) && numeric(value)
          ? num
          : /^(?:!|-not)$/.test(node.op)
            ? bool
            : made
      }
      case 'member':
        return member(
          evaluate(node.of),
          node.name,
          node.args?.map((arg) => evaluate(arg))
        )
      case 'item':
        evaluate(node.index)
        return evaluate(node.of)
      case 'operation':
        return operation(node)
      case 'step':
        vars.set(node.name, numeric(vars.get(node.name) ?? made) ? num : made)
        return none
      case 'set': {
        if (fixedNames.test(node.name)) {
          ask()
        }
        let value = evaluate(node.value)
        if (node.op) {
          const before = vars.get(node.name) ?? none
          value =
            numeric(before) && numeric(value)
              ? num
              : node.op === '+' && before.k === 'list'
                ? join([before, value])
                : made
        }
        vars.set(node.name, node.cast ? cast(node.cast, value) : value)
        return none
      }
      case 'pipeline': {
        let value
        for (const stage of node.stages) {
          value = stage.type === 'command' ? command(stage, value) : evaluate(stage)
          if (stage.type !== 'command') {
            stage.redirects.forEach((target) => place(evaluate(target)))
          }
        }
        return value
      }
      case 'if':
        node.branches.forEach(({ test }) => evaluate(test))
        return either([...node.branches.map(({ body }) => body), node.last])
      case 'try': {
        const outer = item
        const first = either([node.bodies[0], undefined])
        item = data
        const others = node.bodies.slice(1).map((body) => either([body, undefined]))
        item = outer
        return join([first, ...others])
      }
      case 'loop':
        if (node.first) {
          evaluate(node.first)
        }
        return repeat(node.parts, node.body)
      case 'foreach': {
        if (fixedNames.test(node.name)) {
          ask()
        }
        const of = each(evaluate(node.of))
        return join(
          of.map((one) => {
            vars.set(node.name, one.k === 'none' ? data : one)
            return repeat([], node.body)
          })
        )
      }
    }
    return ask()
  }

  try {
    run(parseShell(text))
    return { places, natives, cwd }
  } catch (error) {
    if (error instanceof Ask || error instanceof Unread) {
      return { why: error.message || unread }
    }
    throw error
  }
}
