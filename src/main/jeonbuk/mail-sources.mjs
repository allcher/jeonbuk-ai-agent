import { intakeName } from './catalog.mjs'
import { sameSourceValue } from './approval-facts.mjs'
import { requireSafe } from './folder.mjs'
import { roomMember } from './workroom.mjs'

function destination(catalog, folder) {
  const row =
    folder === intakeName
      ? catalog.data.assistant
      : catalog.data.folders.find((item) => item.name === folder)
  const root = folder === intakeName ? catalog.data.intake : row?.root
  return row && roomMember(root) ? { id: row.id, root } : undefined
}

export function mailSources(catalog, sources, turn) {
  if (sources === undefined || (Array.isArray(sources) && !sources.length)) {
    return []
  }
  requireSafe(
    turn && Array.isArray(sources) && sources.length <= 20,
    '만능봇이 한 번에 근거 스무 개까지 붙일 수 있어요.'
  )
  return sources.map((item) => {
    const { folder, name, value } = item ?? {}
    const row = destination(catalog, folder)
    requireSafe(
      row &&
        typeof name === 'string' &&
        name &&
        name.length <= 150 &&
        !/[\\/:]/.test(name) &&
        typeof value === 'string' &&
        value.trim() &&
        value.length <= 2000,
      '작업실 안의 폴더 이름과 근거 파일 이름, 값을 확인해 주세요.'
    )
    return { folder, name, value, source: `${folder}/${name}`, id: row.id }
  })
}

export async function checkMailSources(catalog, folders, sources, signal, fills) {
  if (!sources.length || !Array.isArray(fills) || fills.length > 400) {
    return []
  }
  const proposed = new Set(
    fills
      .map((fill) => fill?.value)
      .filter((value) => typeof value === 'string' && value.length <= 2000)
  )
  const checked = []
  for (const entries of Map.groupBy(sources, (item) => item.source).values()) {
    const { folder, name, id } = entries[0]
    const row = destination(catalog, folder)
    const values = entries.map((item) => item.value)
    for (const value of proposed) {
      if (!values.includes(value) && entries.some((item) => sameSourceValue(item.value, value))) {
        values.push(value)
      }
    }
    let matches = []
    if (row?.id === id) {
      try {
        matches = await folders.run(row.root, 'mailEvidence', [name, values], signal)
      } catch {
        signal.throwIfAborted()
      }
    }
    values.forEach((value, index) => {
      const original =
        index < entries.length
          ? index
          : entries.findIndex((item, i) => matches[i] && sameSourceValue(item.value, value))
      if (original < 0) {
        return
      }
      const item = entries[original]
      const partial = matches[original] === 'partial' || matches[index] === 'partial'
      checked.push({
        ...item,
        value,
        match: matches[index] && partial ? 'partial' : (matches[index] ?? false),
        missing: matches[index] === undefined
      })
    })
  }
  return checked
}
