import { extname } from 'node:path'

const packages = new Set([
  'os',
  'zipfile',
  'csv',
  'json',
  're',
  'math',
  'datetime',
  'random',
  'statistics',
  'itertools',
  'collections',
  'io',
  'pathlib',
  'decimal',
  'string',
  'time',
  'copy',
  'functools',
  'typing',
  'fs',
  'fs/promises',
  'path',
  'buffer',
  'util',
  'assert'
])
const words = new Set([
  'exist_ok',
  'date',
  'True',
  'False',
  'None',
  'true',
  'false',
  'null',
  'undefined',
  'const',
  'let',
  'var',
  'new',
  'if',
  'else',
  'for',
  'in',
  'of',
  'with',
  'as',
  'await',
  'return',
  'is',
  'and',
  'not',
  'or',
  'import',
  'from',
  'require',
  'async',
  'console',
  'JSON',
  'Math',
  'Date',
  'String',
  'Number',
  'Array',
  'Object',
  'Buffer',
  'Set',
  'Map',
  'Path',
  'print',
  'len',
  'str',
  'int',
  'float',
  'sum',
  'min',
  'max',
  'sorted',
  'list',
  'dict',
  'range',
  'enumerate',
  'zip',
  'set',
  'tuple',
  'bool',
  'type',
  'abs',
  'round',
  'all',
  'any',
  'reversed',
  'open',
  'encoding',
  'newline',
  'ensure_ascii',
  'indent',
  'errors',
  'recursive',
  'flag',
  'mode'
])
const methods = new Set([
  'listdir',
  'makedirs',
  'path',
  'sample',
  'ZipFile',
  'namelist',
  'log',
  'warn',
  'error',
  'stringify',
  'parse',
  'keys',
  'values',
  'entries',
  'map',
  'filter',
  'reduce',
  'forEach',
  'sort',
  'includes',
  'toString',
  'length',
  'split',
  'trim',
  'toUpperCase',
  'toLowerCase',
  'toFixed',
  'push',
  'slice',
  'concat',
  'from',
  'isArray',
  'join',
  'sum',
  'sqrt',
  'pow',
  'min',
  'max',
  'round',
  'floor',
  'ceil',
  'pi',
  'PI',
  'random',
  'randint',
  'choice',
  'shuffle',
  'read',
  'readline',
  'readlines',
  'write',
  'writelines',
  'close',
  'strip',
  'lower',
  'upper',
  'count',
  'format',
  'append',
  'items',
  'get',
  'dumps',
  'loads',
  'dump',
  'load',
  'reader',
  'writer',
  'DictReader',
  'DictWriter',
  'writerow',
  'writerows',
  'findall',
  'match',
  'search',
  'sub',
  'compile',
  'mean',
  'median',
  'date',
  'datetime',
  'today',
  'now',
  'isoformat',
  'year',
  'month',
  'day',
  'weekday',
  'hour',
  'minute',
  'timedelta',
  'days',
  'getFullYear',
  'getMonth',
  'getDate',
  'getDay',
  'getHours',
  'getMinutes',
  'getSeconds',
  'getTime',
  'toISOString',
  'toLocaleDateString',
  'toLocaleTimeString',
  'toLocaleString',
  'padStart',
  'padEnd',
  'repeat',
  'startsWith',
  'endsWith',
  'startswith',
  'endswith',
  'zfill',
  'replace',
  'indexOf',
  'find',
  'some',
  'every',
  'charAt',
  'trunc',
  'abs',
  'strftime',
  'read_text',
  'write_text',
  'read_bytes',
  'write_bytes',
  'exists',
  'is_file',
  'is_dir',
  'iterdir',
  'glob',
  'name',
  'suffix',
  'stem',
  'open',
  'stat',
  'mkdir',
  'readFileSync',
  'readdirSync',
  'writeFileSync',
  'appendFileSync',
  'existsSync',
  'mkdirSync',
  'statSync',
  'copyFileSync',
  'readFile',
  'readdir',
  'writeFile',
  'appendFile',
  'copyFile',
  'basename',
  'extname',
  'promises'
])
const fileCall =
  /^(?:open|Path|listdir|makedirs|exists|ZipFile|readFileSync|readdirSync|writeFileSync|appendFileSync|existsSync|mkdirSync|statSync|copyFileSync|readFile|readdir|writeFile|appendFile|copyFile|glob)$/
const literal = (word) => /^(['"])[\s\S]*\1$/.test(word ?? '')
const askCode = '코드가 쓸 파일과 동작을 확인해야 합니다'

// 'sys' also reaches folders and modules, so only its everyday parts pass.
const onlyTalks = (text) =>
  !/\bsys\b(?!\.(?:version|version_info|stdout|stderr|stdin|exit|argv|maxsize)\b)/.test(
    text.replace(/\bimport\s+sys\b(?!\s+as\b)/g, '')
  )

// Recognise a small, literal subset. Never evaluate code to learn the paths it uses.
export async function reviewCode(text, { python, pathOf, reviewScript, ask, restricted }) {
  const unknown = () => {
    if (!restricted) {
      ask(askCode)
    }
  }
  const tokens = text.match(/"[^"\r\n]*"|'[^'\r\n]*'|[a-zA-Z_]\w*|\d+(?:\.\d+)?|[^\s]/g) ?? []
  const known = new Set()
  const strings = new Map()
  const stringOf = (word) => (literal(word) ? word.slice(1, -1) : strings.get(word))
  async function loadModule(name) {
    if (python && name === 'sys' && onlyTalks(text)) {
      known.add(name)
      return
    }
    if (!name) {
      ask(askCode)
      return
    }
    known.add(name)
    if (packages.has(name.replace(/^node:/, ''))) {
      return
    }
    if (python && /^\w+$/.test(name)) {
      await reviewScript(`${name}.py`)
    } else if (!python && /^\.\.?[\\/]/.test(name)) {
      await reviewScript(extname(name) ? name : `${name}.js`)
    } else {
      ask('불러올 꾸러미의 동작을 확인할 수 없습니다')
    }
  }
  if (/`|\\(?:x[\da-f]{2}|u[\da-f]{4})/i.test(text)) {
    ask(askCode)
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    const before = tokens[i - 1]
    const after = tokens[i + 1]
    const arg = tokens[i + 2]
    if (literal(token)) {
      const value = stringOf(token)
      if (
        (restricted ? /^(?:[a-z]:[\\/]|[\\/]{2}|\.\.[\\/])/i : /[\\/]/).test(value) ||
        /\.lnk$/i.test(value)
      ) {
        await pathOf(value.replaceAll('\\\\', '\\'))
      }
      continue
    }
    if (token === 'require' && after === '(') {
      if (tokens[i + 3] !== ')') {
        ask(askCode)
      }
      await loadModule(stringOf(arg))
    } else if (python && (token === 'from' || (token === 'import' && tokens[i - 2] !== 'from'))) {
      await loadModule(after)
    } else if (!python && (token === 'from' || (token === 'import' && literal(after)))) {
      await loadModule(stringOf(after))
    } else if (before === '.') {
      if (!methods.has(token) || (token === 'join' && tokens[i - 2] === 'path')) {
        unknown()
      }
    } else if (after === '=' || ['as', 'for', 'let', 'var', 'const'].includes(before)) {
      known.add(token)
      if (literal(arg)) {
        strings.set(token, stringOf(arg))
      }
    } else if (/^[a-z_]/i.test(token)) {
      if (!words.has(token) && !known.has(token) && !packages.has(token) && after !== ':') {
        unknown()
      }
    } else if (!/^(?:[\d.]+|[()[\]{},;:+*/%<>=!?-])$/.test(token)) {
      unknown()
    }
    if (fileCall.test(token) && after === '(') {
      const path = stringOf(arg)
      if (!path || ![',', ')'].includes(tokens[i + 3])) {
        unknown()
      } else {
        await pathOf(path.replaceAll('\\\\', '\\'))
      }
    }
  }
}
