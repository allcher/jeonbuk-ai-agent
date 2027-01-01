// Reads a shell line as commands and arguments, and reports the files whose contents it replaces.
import { basename } from 'node:path'

export const aliases = {
  sc: 'set-content',
  ac: 'add-content',
  tee: 'tee-object',
  epcsv: 'export-csv',
  ni: 'new-item',
  copy: 'copy-item',
  cp: 'copy-item',
  cpi: 'copy-item',
  move: 'move-item',
  mv: 'move-item',
  mi: 'move-item',
  gc: 'get-content',
  cat: 'get-content',
  type: 'get-content',
  gci: 'get-childitem',
  ls: 'get-childitem',
  dir: 'get-childitem',
  gi: 'get-item',
  ipcsv: 'import-csv',
  sls: 'select-string',
  select: 'select-object',
  sort: 'sort-object',
  where: 'where-object',
  '?': 'where-object',
  '%': 'foreach-object',
  cd: 'set-location',
  chdir: 'set-location',
  sl: 'set-location',
  pushd: 'push-location',
  popd: 'pop-location',
  curl: 'invoke-webrequest',
  wget: 'invoke-webrequest',
  iwr: 'invoke-webrequest',
  irm: 'invoke-restmethod',
  md: 'mkdir'
}
const path = ['path', 'literalpath', 'pspath', 'lp']
const common = [
  'encoding',
  'erroraction',
  'filter',
  'include',
  'exclude',
  'delimiter',
  'outvariable'
]
const switches = [
  'force',
  'append',
  'noclobber',
  'nonewline',
  'notypeinformation',
  'recurse',
  'passthru',
  'raw',
  'wait',
  'confirm',
  'whatif',
  'verbose',
  'update',
  'usebasicparsing',
  'asbytestream',
  'container',
  'file',
  'directory',
  'hidden'
]
// at: which plain argument is the path. to: the parameters that name what gets written.
const writers = {
  'set-content': { to: path, values: ['value'], order: ['path', 'value'] },
  'add-content': { to: path, values: ['value'], order: ['path', 'value'], adds: true },
  'out-file': { to: ['filepath', ...path], values: ['inputobject', 'width'], order: ['filepath'] },
  'tee-object': {
    to: ['filepath', ...path],
    values: ['inputobject', 'variable'],
    order: ['filepath']
  },
  'export-csv': { to: path, values: ['inputobject'], order: ['path', 'delimiter'] },
  'export-clixml': { to: path, values: ['inputobject', 'depth'], order: ['path'] },
  'new-item': {
    to: path,
    values: ['itemtype', 'type', 'value', 'name', 'target'],
    order: ['path']
  },
  'copy-item': { to: ['destination'], values: path, order: ['path', 'destination'] },
  'move-item': { to: ['destination'], values: path, order: ['path', 'destination'] },
  'compress-archive': {
    to: ['destinationpath'],
    values: ['compressionlevel', ...path],
    order: ['path', 'destinationpath']
  },
  'expand-archive': {
    to: ['destinationpath'],
    values: path,
    order: ['path', 'destinationpath']
  },
  robocopy: { to: ['destination'], values: ['source'], order: ['source', 'destination', 'file'] }
}
// These use text from the pipeline as a file's address.
const pipedPath = new Set([
  'get-childitem',
  'get-item',
  'import-csv',
  'import-clixml',
  'copy-item',
  'move-item',
  'get-filehash',
  'test-path',
  'set-location'
])
const readers = new Set([
  ...pipedPath,
  'get-content',
  'get-itemproperty',
  'push-location',
  'rename-item',
  'mkdir',
  'ren',
  'findstr',
  'more',
  'tree',
  'rg',
  'grep',
  'head',
  'tail',
  'wc',
  'node',
  'python',
  'py'
])
const valueOnly =
  /^(?:value|encoding|totalcount|first|head|tail|last|itemtype|type|filter|include|exclude|delimiter|header|newname|name|depth|width|inputobject|pattern)$/
const keyword =
  /^(?:if|else|elseif|foreach|for|while|do|try|catch|finally|switch|function|until|begin|process|end)$/i

const inText = /\$([\p{L}\p{N}_]+)(\.(?:Count|Name|Length|Year|Month|Day)\b)?/giu
const alone = /\$([\p{L}\p{N}_]+)((?:\.[\p{L}\p{N}_]+)+)?/gu

function tokenize(text, vars) {
  const tokens = []
  const adjacent = (at) => at > 0 && !/[\s;|&(){},<>]/.test(text[at - 1])
  let i = 0
  while (i < text.length) {
    const char = text[i]
    if (/[^\S\r\n]/.test(char)) {
      i++
      continue
    }
    const here = /^@(['"])[^\S\r\n]*\r?\n([\s\S]*?)\r?\n\1@/.exec(text.slice(i))
    if (here) {
      tokens.push({ word: here[2], quoted: true })
      i += here[0].length
      continue
    }
    if (/[;\r\n]/.test(char)) {
      tokens.push({ op: ';' })
      i++
      continue
    }
    const redirect = /^(?:[1-6*])?(>{1,2})(?:&\d)?/.exec(text.slice(i))
    if (redirect && (char === '>' || !adjacent(i))) {
      if (!redirect[0].includes('&')) {
        tokens.push({ op: redirect[1] })
      }
      i += redirect[0].length
      continue
    }
    if (/[|&(){},<]/.test(char)) {
      tokens.push({ op: char, glued: char === '(' && adjacent(i) })
      i++
      continue
    }
    let word = ''
    let raw = ''
    let quoted = false
    let pieces = 0
    let item = false
    let hidden = false
    // In "$name.txt" the dot is text. Outside quotes it asks for a property.
    const fill = (part, shape) =>
      part.replace(shape, (all, name, property) => {
        const value = vars.get(`$${name.toLowerCase()}`)
        item ||= /^(?:_|psitem)$/i.test(name)
        hidden ||= value === undefined
        return (!property && value) || '*'
      })
    while (i < text.length && !/[\s;|&(){},<>]/.test(text[i])) {
      const mark = text[i]
      if (mark === "'" || mark === '"') {
        const end = text.indexOf(mark, i + 1)
        if (end === -1) {
          return
        }
        const inside = text.slice(i + 1, end)
        word += mark === '"' ? fill(inside, inText) : inside
        raw += inside
        quoted = true
        pieces++
        i = end + 1
      } else {
        const part = /^[^\s;|&(){},<>'"]+/.exec(text.slice(i))[0]
        word += fill(part, alone)
        raw += part
        pieces++
        i += part.length
      }
    }
    tokens.push({ word, raw, quoted, item, hidden, joined: pieces > 1 })
  }
  return tokens
}

// Blocks hold pipelines, pipelines hold commands, and commands hold arguments.
function build(tokens) {
  let at = 0
  function block(until) {
    const pipelines = []
    let pipeline = []
    let command = { args: [], redirects: [] }
    let joining = false
    const endCommand = () => {
      if (command.args.length || command.redirects.length) {
        pipeline.push(command)
      }
      command = { args: [], redirects: [] }
      joining = false
    }
    const endPipeline = () => {
      endCommand()
      if (pipeline.length) {
        pipelines.push(pipeline)
      }
      pipeline = []
    }
    function add(arg) {
      const last = command.redirects.at(-1)
      if (last && !last.arg) {
        last.arg = arg
      } else if (joining) {
        command.args.at(-1).push(arg)
      } else {
        command.args.push([arg])
      }
      joining = false
    }
    while (at < tokens.length) {
      const token = tokens[at++]
      if (token.word !== undefined) {
        add(token)
      } else if (token.op === '(' || token.op === '{') {
        const inside = block(token.op === '(' ? ')' : '}')
        if (!inside) {
          return
        }
        const word = keyword.test(command.args[0]?.[0].raw ?? '')
        add({ inside, script: token.op === '{', glued: token.glued })
        // 'if (…) {…}' may be followed by another command on the same line.
        if (token.op === '{' && word) {
          endPipeline()
        }
      } else if (token.op === ')' || token.op === '}') {
        if (token.op !== until) {
          return
        }
        endPipeline()
        return pipelines
      } else if (token.op === '|') {
        if (tokens[at]?.op === '|') {
          at++
          endPipeline()
        } else {
          endCommand()
        }
      } else if (token.op === ',') {
        joining = command.args.length > 0
      } else if (token.op.startsWith('>')) {
        command.redirects.push({ adds: token.op === '>>' })
      } else if (token.op === ';' || token.op === '&') {
        endPipeline()
      } else {
        return
      }
    }
    if (until) {
      return
    }
    endPipeline()
    return pipelines
  }
  return block()
}

const nameOf = (command) => {
  const first = command.args[0]?.[0]
  if (!first || first.quoted || first.word === undefined) {
    return ''
  }
  const name = basename(first.raw)
    .toLowerCase()
    .replace(/\.exe$/, '')
  return aliases[name] ?? name
}

function readArguments(command, rule) {
  const known = [...rule.to, ...rule.values, ...rule.order, ...common, ...switches]
  const given = new Map()
  const plain = []
  let unclear = false
  const words = command.args.slice(1)
  for (let i = 0; i < words.length; i++) {
    const first = words[i][0]
    const flag = !first.quoted && /^-([a-z]\w*)(?::(.*))?$/i.exec(first.raw ?? '')
    if (!flag) {
      if (!/^\/[a-z-]+(?::\S+)?$/i.test(first.raw ?? '')) {
        plain.push(words[i])
      }
      unclear ||= !first.quoted && /^@\w/.test(first.raw ?? '')
      continue
    }
    const name = flag[1].toLowerCase()
    const matches = [...new Set(known.filter((key) => key.startsWith(name)))]
    const full = known.includes(name) ? name : matches.length === 1 ? matches[0] : undefined
    if (!full) {
      unclear = true
    } else if (switches.includes(full)) {
      given.set(full, [])
    } else if (flag[2]) {
      given.set(full, [{ word: flag[2], raw: flag[2] }, ...words[i].slice(1)])
    } else {
      given.set(full, words[++i] ?? [])
    }
  }
  const order = rule.order.filter(
    (key) => !given.has(key) && !(path.includes(key) && path.some((other) => given.has(other)))
  )
  for (const [i, words] of plain.entries()) {
    if (order[i]) {
      given.set(order[i], words)
    } else if (rule.order.at(-1) !== 'file') {
      unclear = true
    }
  }
  return { given, unclear }
}

// What '$_' holds: names found in a folder, words typed here, or something only known when it runs.
function kindOf(command, before) {
  const name = nameOf(command)
  const first = command.args[0]?.[0]
  if (['get-childitem', 'get-item', 'get-location'].includes(name)) {
    return 'listing'
  }
  if (/^(?:where|sort|select|foreach)-object$/.test(name) && before) {
    return name === 'foreach-object' ? 'content' : before
  }
  if (first?.inside) {
    return first.inside.length === 1 ? pipelineKind(first.inside[0]) : 'content'
  }
  if (first?.raw === '@' && command.args[1]?.[0].inside) {
    return pipelineKind(command.args[1][0].inside[0] ?? [])
  }
  if (first && (first.quoted || /^\d+(?:\.\.\d+)?$/.test(first.raw))) {
    return first.hidden || first.item || first.joined ? 'content' : 'literal'
  }
  return 'content'
}
function pipelineKind(pipeline) {
  let kind
  for (const command of pipeline) {
    kind = kindOf(command, kind)
  }
  return kind
}
const single = (arg) => {
  const only = arg?.inside?.length === 1 && arg.inside[0].length === 1 && arg.inside[0][0]
  const words = only && !only.redirects.length && only.args.length === 1 && only.args[0]
  return words && words.length === 1 && words[0].quoted && !words[0].joined ? words[0] : undefined
}

/**
 * Calls write(path, { into, from }) for each file that gets new contents, cd(path) as the folder
 * changes, and unclear(kind) when an address is only known once the line runs.
 */
export async function shellWrites(text, { vars, write, cd, unclear }) {
  const tokens = tokenize(text, vars)
  const tree = tokens && build(tokens)
  if (!tree) {
    await unclear('write')
    return
  }
  function valueOf(arg) {
    const word = arg?.inside && !arg.glued ? single(arg) : arg
    if (!word || word.word === undefined || word.hidden || !word.word) {
      return
    }
    // A leading unknown could be a whole address.
    return word.word.startsWith('*') && word.raw?.startsWith('$') ? undefined : word.word
  }
  async function writeTo(words, more) {
    if (!words?.length) {
      await unclear('write')
      return
    }
    for (const arg of words) {
      if (/^(?:\$null|nul)$/i.test(arg.raw ?? '')) {
        continue
      }
      const value = valueOf(arg)
      if (value === undefined) {
        await unclear('write')
      } else if (!more?.adds) {
        await write(value, more)
      }
    }
  }
  async function readsUnknown(command, name, itemKind, before) {
    let previous
    let own = false
    for (const words of command.args.slice(1)) {
      const first = words[0]
      const flag = !first.quoted && /^-([a-z]\w*)/i.exec(first.raw ?? '')?.[1].toLowerCase()
      if (flag) {
        previous = flag
        continue
      }
      const searching = name === 'select-string' && !own && previous === undefined
      if (name === 'rename-item' && own) {
        continue
      }
      if (!valueOnly.test(previous ?? '') && !searching) {
        for (const arg of words) {
          const kind = arg.inside && !arg.script && !single(arg) ? kindOfInside(arg) : undefined
          if ((kind && kind !== 'listing') || (arg.item && itemKind === 'content')) {
            await unclear('read')
          }
        }
        own = true
      }
      own ||= searching
      previous = undefined
    }
    if (!own && before === 'content' && pipedPath.has(name)) {
      await unclear('read')
    }
  }
  const kindOfInside = (arg) =>
    arg.inside.length === 1 ? (pipelineKind(arg.inside[0]) ?? 'content') : 'content'

  async function visit(command, before, itemKind) {
    let name = nameOf(command)
    // 'cmd /c type nul' without quotes. Quoted code is reviewed on its own.
    if (/^(?:cmd|powershell|pwsh)$/.test(name)) {
      const at = command.args.findIndex((x) => /^(?:\/c|-c|-command)$/i.test(x[0].raw ?? ''))
      const rest = at > 0 ? command.args.slice(at + 1) : []
      if (rest.length && !rest[0][0].quoted) {
        await visit({ args: rest, redirects: command.redirects }, before, itemKind)
        return
      }
    }
    for (const words of command.args) {
      for (const arg of words) {
        if (arg.inside) {
          const kind = name === 'foreach-object' || name === 'where-object' ? before : itemKind
          await walk(arg.inside, arg.script ? (kind ?? itemKind) : itemKind)
        }
      }
    }
    for (const { arg, adds } of command.redirects) {
      await writeTo(arg && [arg], { adds })
    }
    if (name === 'set-location' || name === 'push-location') {
      const target = command.args.slice(1).find((x) => !x[0].raw?.startsWith('-'))
      await cd(target && valueOf(target[0]))
    } else if (name === 'pop-location') {
      await cd()
    }
    if (/^(?:invoke-webrequest|invoke-restmethod|git)$/.test(name)) {
      for (const [i, words] of command.args.entries()) {
        const out = /^(?:-o|-outfile|--output)(?:[=:](.+))?$/i.exec(words[0].raw ?? '')
        if (out && !(name === 'git' && /^-o$/i.test(words[0].raw))) {
          await writeTo(out[1] ? [{ word: out[1], raw: out[1] }] : command.args[i + 1])
        } else if (/^(?:-O|--remote-name)$/.test(words[0].raw ?? '')) {
          await unclear('write')
        }
      }
    }
    const rule = Object.hasOwn(writers, name) ? writers[name] : undefined
    if (!rule) {
      if (readers.has(name) || name === 'select-string') {
        await readsUnknown(command, name, itemKind, before)
      }
      return
    }
    const { given, unclear: odd } = readArguments(command, rule)
    if (odd) {
      await unclear('write')
    }
    const itemType = [...(given.get('itemtype') ?? given.get('type') ?? [])][0]?.word ?? ''
    if (name === 'new-item' && (!given.has('force') || /^d/i.test(itemType))) {
      const target = path.map((key) => given.get(key)).find(Boolean)
      if (
        target?.some((arg) => (arg.item && itemKind === 'content') || (arg.inside && !single(arg)))
      ) {
        await unclear('read')
      }
      return
    }
    const target = rule.to.map((key) => given.get(key)).find(Boolean)
    if (name === 'tee-object' && !target && given.has('variable')) {
      return
    }
    if (name === 'copy-item' || name === 'move-item') {
      const from = path.map((key) => given.get(key)).find(Boolean)
      if (!from && !before) {
        await unclear('write')
      }
      for (const arg of from ?? []) {
        if (
          (arg.inside && !single(arg) && kindOfInside(arg) !== 'listing') ||
          (arg.item && itemKind === 'content')
        ) {
          await unclear('read')
        }
      }
      if (!from && before === 'content') {
        await unclear('read')
      }
      const names = (from ?? [{}]).map((arg) => basename(valueOf(arg) ?? '*'))
      for (const one of names) {
        await writeTo(target ?? [{ word: '.', raw: '.' }], { from: one })
      }
      return
    }
    if (name === 'expand-archive' || name === 'robocopy') {
      // Without -Force the shell itself refuses to replace a file.
      if (name === 'robocopy' || given.has('force')) {
        await writeTo(target ?? [{ word: '.', raw: '.' }], { from: '*' })
      }
      return
    }
    if (name === 'new-item' && given.has('name')) {
      const parent = target ? valueOf(target[0]) : '.'
      const child = valueOf(given.get('name')[0])
      await writeTo(parent && child ? [{ word: `${parent}/${child}` }] : undefined)
      return
    }
    await writeTo(target, { adds: rule.adds || given.has('append') })
  }
  async function walk(pipelines, itemKind) {
    for (const pipeline of pipelines) {
      let before
      for (const command of pipeline) {
        await visit(command, before, itemKind)
        before = kindOf(command, before)
      }
    }
  }
  await walk(tree)
}
