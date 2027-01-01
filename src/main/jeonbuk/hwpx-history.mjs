const titleOf = (args) =>
  Array.isArray(args.blocks) ? args.blocks.find((b) => b?.type === 'title')?.text : undefined
const folderOf = (args) => JSON.stringify(args.folders ?? [])

function unpack(value) {
  if (typeof value !== 'string') {
    return value
  }
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function saved(input, content) {
  const result = unpack(
    Array.isArray(content)
      ? content
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('')
      : content
  )
  if (input.replace === true) {
    return (
      typeof result === 'string' &&
      result.startsWith('처리했습니다. 작업 폴더에서 이전 글을 복원할 수 있습니다.')
    )
  }
  return (
    typeof input.name === 'string' &&
    result?.name === input.name &&
    folderOf(input) === folderOf(result) &&
    result.result?.startsWith?.('한글 문서를 저장했습니다.')
  )
}

/** Only paired successful calls from this conversation can identify a previous draft. */
export function draftHistory() {
  const records = new Map()
  let request
  let attempted = false
  function remember(input, original) {
    if (!original || typeof original !== 'string' || typeof input.name !== 'string') {
      return
    }
    const record = { folder: folderOf(input), name: input.name, title: titleOf(input), original }
    records.set(JSON.stringify(record), record)
  }
  function replay(messages) {
    const calls = new Map()
    request = ''
    for (const { role, content } of messages) {
      if (role === 'user' && typeof content === 'string') {
        request = content
      }
      if (!Array.isArray(content)) {
        continue
      }
      if (role === 'user' && !content.some((p) => p.type === 'tool_result')) {
        const text = content
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n')
        if (text) {
          request = text
        }
      }
      for (const part of content) {
        if (
          role === 'assistant' &&
          part.type === 'tool_use' &&
          part.id &&
          part.name === 'school_hwpx'
        ) {
          const input = unpack(part.input)
          if (input?.original) {
            attempted = true
            calls.set(part.id, input)
          }
        }
        if (role !== 'user' || part.type !== 'tool_result') {
          continue
        }
        const input = calls.get(part.tool_use_id)
        calls.delete(part.tool_use_id)
        if (input && !part.is_error && saved(input, part.content)) {
          remember(input, input.original)
        }
      }
    }
  }
  function resolve(args) {
    const title = titleOf(args)
    const local = [...records.values()].filter((r) => r.folder === folderOf(args))
    const exact = local.filter((r) => r.name === args.name)
    const matches = exact.length ? exact : local.filter((r) => title && r.title === title)
    const origins = new Set(matches.map((r) => r.original))
    const original = args.original ?? (origins.size === 1 ? [...origins][0] : undefined)
    const followUp = local.some((r) => r.original === original || r.name === original)
    const ambiguous = origins.size > 1 || ((attempted || records.size > 0) && !origins.size)
    // An explicit draft can still be the fact source when the last saved result is being edited.
    const prior = matches.filter((r) => r.original === original)
    const previous =
      prior.length === 1 && !local.some((r) => r.name === original) ? prior[0].name : undefined
    return { original, followUp, request, ambiguous, previous }
  }
  return { remember, replay, resolve }
}
