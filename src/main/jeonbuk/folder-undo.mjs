import { mkdirSync, rmdirSync } from 'node:fs'
import { check, requireSafe } from './folder.mjs'
import { identity, roomMember } from './workroom.mjs'

function created(catalog, id) {
  return catalog.data.folders.filter((row) => row.creation?.id === id && roomMember(row.root))
}

export function withCreations(catalog, report) {
  const latest = catalog.data.folders.findLast(
    (row) => row.creation && roomMember(row.root)
  )?.creation
  if (!latest || (report && report.at >= latest.at && report.id !== latest.id)) {
    return report
  }
  if (report?.id === latest.id) {
    return { ...report, undoable: true }
  }
  if (!latest.id.startsWith('folders:')) {
    return report
  }
  return {
    id: latest.id,
    at: latest.at,
    foldersOnly: true,
    remaining: 0,
    workroom: true,
    undoable: true,
    files: created(catalog, latest.id).map((row) => ({
      name: row.name,
      reason: '폴더와 봇을 만들었어요'
    }))
  }
}

// The original directory must still be empty at the instant it is removed.
export async function undoCreations({ catalog, tickets, remove, bots, delegations }, id, report) {
  const rows = created(catalog, id)
  requireSafe(report || rows.length, '이번에 만든 폴더를 찾지 못했습니다.')
  const notices = []
  for (const row of rows) {
    let reason
    try {
      requireSafe(catalog.byBot(row.botId) === row && identity(row.root) === row.creation.original)
      check(row.root, true)
      if (
        tickets.busy(row.botId) ||
        delegations.items().some((item) => item.folder === row.id && item.state === 'working')
      ) {
        reason = '아직 일하고 있어 봇과 폴더를 남겼어요'
      } else if (
        !bots ||
        row.creation.contact === 'teacher' ||
        bots.hasChat?.(row.botId, row.id, !!report && row.creation.contact === 'mail')
      ) {
        reason = '대화를 지키기 위해 봇과 폴더를 남겼어요'
      } else if (
        report?.files.some(
          (file) =>
            !file.restored &&
            file.issue &&
            (file.location === row.name || file.location?.startsWith(`${row.name} / `))
        )
      ) {
        reason = '돌려놓지 못한 파일이 있어 폴더와 봇을 남겼어요'
      } else {
        rmdirSync(row.root)
        try {
          remove(row.id)
          await bots.remove(row.botId)
          reason = '빈 폴더와 봇을 거뒀어요'
        } catch {
          if (!identity(row.root)) {
            mkdirSync(row.root)
          }
          if (!catalog.byBot(row.botId)) {
            catalog.save({ ...catalog.data, folders: [...catalog.data.folders, row] })
          }
          reason = '봇을 거두지 못해 폴더를 남겼어요'
        }
        if (!catalog.byBot(row.botId)) {
          try {
            bots.forget?.(row.id)
          } catch {
            reason = '빈 폴더와 봇을 거뒀지만 파일 목록을 새로 열어야 해요'
          }
        }
      }
    } catch (error) {
      reason = ['ENOTEMPTY', 'EEXIST'].includes(error.code)
        ? '새 자료가 있어 폴더와 봇을 남겼어요'
        : '폴더가 달라졌거나 사용 중이라 남겼어요'
    }
    notices.push({ name: `${row.name} (폴더)`, reason })
  }
  if (rows.length) {
    catalog.save({
      ...catalog.data,
      folders: catalog.data.folders.map((row) =>
        row.creation?.id === id && !report?.undoable ? { ...row, creation: undefined } : row
      )
    })
  }
  return {
    id,
    at: rows[0]?.creation.at,
    foldersOnly: !report,
    remaining: 0,
    workroom: true,
    undoable: false,
    ...report,
    files: [...(report?.files ?? []), ...notices]
  }
}
