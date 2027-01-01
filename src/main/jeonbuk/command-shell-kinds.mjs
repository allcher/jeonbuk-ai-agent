// What a value of a shell line may be. Nothing here is run.
export class Ask extends Error {}
export const computed = '파일 위치를 계산해서 만듭니다'
export const content = '어느 파일을 열지 미리 알 수 없습니다'
export const unread = '실행할 때 파일 위치나 명령을 만듭니다'
export const ask = (why = unread) => {
  throw new Ask(why)
}

export const none = { k: 'none' }
export const bool = { k: 'bool' }
export const num = { k: 'num' }
export const piece = { k: 'piece' }
// The end of a name, which may be nothing at all.
export const part = { k: 'piece', empty: true }
export const [hole, gap] = ['\ue000', '\ue001']
export const file = { k: 'file' }
export const date = { k: 'date' }
export const here = { k: 'cwd' }
export const object = { k: 'object' }
export const data = { k: 'data', why: content }
export const made = { k: 'data', why: computed }
export const unset = { k: 'data', why: '변수의 값이나 위치를 확인할 수 없습니다' }
export const exact = (value, number = false) => ({ k: 'text', value, number })
export const numeric = (value) => value.k === 'num' || (value.k === 'text' && value.number)
export const each = (value) => (value.k === 'list' ? value.of : [value])

export function join(values) {
  const of = values.flatMap(each).filter((value) => value.k !== 'none')
  if (of.length < 2) {
    return of[0] ?? none
  }
  if (of.every((value) => value.k === of[0].k) && !['text', 'data', 'shape'].includes(of[0].k)) {
    return of.find((value) => value.empty) ?? of[0]
  }
  const unknown = of.find((value) => value.k === 'object') ?? of.find((value) => value.k === 'data')
  return unknown ?? (of.length > 64 ? data : { k: 'list', of })
}
export function written(values) {
  const of = values.filter((value) => value.k !== 'none')
  const unknown = of.find(
    (value) => !['text', 'shape', 'num', 'piece', 'bool', 'file'].includes(value.k)
  )
  if (unknown) {
    return unknown.k === 'data' ? unknown : data
  }
  if (of.some((value) => value.k === 'file')) {
    const tail = of.slice(1)
    const plain = tail.every((value) => value.k === 'text' && !/[\\/:]/.test(value.value))
    return of[0].k === 'file' && plain ? file : data
  }
  const holes = of.some((value) => value.k !== 'text')
  const value = of.map((one) => one.value ?? (one.empty ? gap : hole)).join('')
  // '..' that only appears once the pieces meet is a parent folder made by calculation.
  const ups = (text) => text?.split('..').length - 1 || 0
  if (ups(value) > of.reduce((sum, one) => sum + ups(one.value), 0)) {
    return made
  }
  return holes ? { k: 'shape', value } : exact(value)
}
// A date written this way always holds a digit or a letter and never a folder mark.
export function dated(format) {
  return format?.k === 'text' &&
    /[yMdHhms]/.test(format.value) &&
    format.value.length > 1 &&
    !/[\\/:.%*?"<>|]/.test(format.value)
    ? piece
    : made
}

export const fileParts = {
  name: piece,
  basename: part,
  extension: part,
  fullname: file,
  length: num,
  lastwritetime: date,
  creationtime: date,
  lastaccesstime: date,
  psiscontainer: bool,
  exists: bool,
  isreadonly: bool,
  mode: data,
  attributes: data
}
export const dateParts = /^(?:year|month|day|hour|minute|second|dayofyear)$/
export const textCalls =
  /^(?:tostring|toupper|tolower|trim|trimstart|trimend|split|replace|substring|padleft|padright|contains|startswith|endswith|indexof|lastindexof|insert|remove|tochararray)$/

export function member(value, name, args) {
  const kind = each(value)[0]?.k
  if (args) {
    if (kind === 'object' || each(value).some((one) => one.k === 'object')) {
      ask()
    }
    if (kind === 'file') {
      return name === 'tostring' ? file : ask()
    }
    if (kind === 'date') {
      if (/^add(?:days|months|years|hours|minutes|seconds)$/.test(name)) {
        return date
      }
      return name === 'tostring' ? dated(args[0]) : /^to\w+string$/.test(name) ? data : ask()
    }
    if (name === 'getenumerator' && value.row) {
      return value
    }
    if (!textCalls.test(name)) {
      ask()
    }
    if (name === 'tostring') {
      const format = args[0]?.value
      return numeric(value) && (!args.length || /^(?:[0#]*0|[dD]\d*)$/.test(format ?? ''))
        ? piece
        : args.length
          ? made
          : value
    }
    return /^(?:contains|startswith|endswith)$/.test(name) ? bool : /index/.test(name) ? num : made
  }
  if (name === 'count' || (name === 'length' && kind !== 'object')) {
    return num
  }
  if (kind === 'file') {
    return Object.hasOwn(fileParts, name) ? fileParts[name] : made
  }
  if (kind === 'date') {
    return dateParts.test(name) ? num : name === 'dayofweek' ? piece : name === 'date' ? date : data
  }
  if (kind === 'cwd') {
    return name === 'path' ? here : made
  }
  return kind === 'data' ? value : made
}

export const numbers = /^(?:int|int32|int64|long|double|decimal|float|single|byte)$/
export function cast(type, value) {
  if (numbers.test(type)) {
    return num
  }
  if (type === 'string') {
    return ['text', 'shape', 'piece', 'num', 'data'].includes(value.k) ? value : written([value])
  }
  if (type === 'datetime') {
    return date
  }
  if (type === 'bool') {
    return bool
  }
  if (type === 'void') {
    return none
  }
  return ['array', 'pscustomobject', 'ordered'].includes(type)
    ? value
    : type === 'char'
      ? made
      : ask()
}
export function fixed({ of, name, args }) {
  if (of === 'math' || (/^(?:int|double|decimal|int32)$/.test(of) && name === 'parse')) {
    return num
  }
  if (of === 'string' && /^(?:join|format|concat)$/.test(name) && args) {
    return made
  }
  if (of === 'string' && /^isnullor(?:empty|whitespace)$/.test(name)) {
    return bool
  }
  if (of === 'datetime' && /^(?:now|today|parse|parseexact)$/.test(name)) {
    return date
  }
  return of === 'text.encoding' && /^(?:utf8|default|unicode)$/.test(name) && !args ? object : ask()
}
