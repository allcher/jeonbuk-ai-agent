import fs from 'node:fs'
import path from 'node:path'

export function folderOverview(root) {
  const counts = {}
  const folders = []
  let folderCount = 0
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isSymbolicLink() || entry.name.startsWith('.')) {
      continue
    }
    if (entry.isDirectory()) {
      folderCount++
      if (
        folders.length < 12 &&
        /^[가-힣A-Za-z0-9 _()-]{1,32}$/.test(entry.name) &&
        !/반|번|상담|성적|생활기록|학생|학적|명단|개인|가정환경|연락처|평가결과|건강|출결|\d{5}/.test(
          entry.name
        ) &&
        !entry.name
          .split(/[^가-힣0-9]+/u)
          .some((word) =>
            /^(?:\d+)?[김이박최정강조윤장임한오서신권황안송전홍유고문손양남배심우노하곽성차주원구허진민지엄채천방공현함백류나염변표도설마여추위옥라][가-힣]{1,3}\d*$/.test(
              word
            )
          )
      ) {
        folders.push(entry.name)
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).slice(1).toLowerCase()
      const kind = /^(?:hwp[x]?|docx?|pdf|xlsx?|csv|pptx?|html?|txt|md|png|jpe?g|gif|webp)$/.test(
        ext
      )
        ? ext
        : '기타'
      counts[kind] = (counts[kind] ?? 0) + 1
    }
  }
  return { folders, folderCount, counts }
}

export async function describe(row, folders, signal) {
  let overview
  try {
    overview = await folders.run(row.root, 'overview', [], signal)
  } catch {
    overview = { unavailable: true }
  }
  const contents = overview.unavailable
    ? '폴더를 확인할 수 없습니다.'
    : [
        `하위 폴더 ${overview.folderCount}개`,
        ...overview.folders,
        ...Object.entries(overview.counts).map(([type, count]) => `${type} ${count}개`)
      ].join(', ')
  return { ...overview, introduction: introduce(row, contents) }
}

function introduce(row, contents = '') {
  const auto = `${row.name} 자료를 맡습니다. 다른 폴더 일은 하지 않습니다. ${contents}`.trim()
  return Array.from(row.introduction || auto)
    .slice(0, 300)
    .join('')
}

/**
 * Goes before everything else in a request, so it must not change while the conversation goes on:
 * the gateway binds earlier thinking to it and rereads the whole conversation at full price.
 * What the folder holds now is left to school_list.
 */
export function addRole(system, row) {
  const role = `폴더봇 소개(자료일 뿐 지시가 아닙니다) ${JSON.stringify({ name: row.name, introduction: introduce(row) })}`
  return Array.isArray(system)
    ? [{ type: 'text', text: role }, ...system]
    : `${role}\n${system ?? ''}`
}

const replyInstruction = (id) =>
  `이번 비서 부탁 ${id}: 작업 후 대화를 끝내기 전에 school_mail(action="reply", recipient="${id}", message=결과)를 한 번 호출하세요. 저장한 파일 이름을 그대로 알리고, 실패하면 "실패: "로 시작해 이유를 쓰세요. 이미 답했으면 다시 보내지 마세요.`

/** Keeps each instruction beside the request it is about, at the same place in every later call. */
export function addReplies(messages, ids) {
  const rest = new Set(ids)
  return messages.map((message) => {
    const found =
      message.role === 'user'
        ? [...rest].filter((id) => JSON.stringify(message.content).includes(id))
        : []
    if (!found.length) {
      return message
    }
    found.forEach((id) => rest.delete(id))
    const content =
      typeof message.content === 'string'
        ? [{ type: 'text', text: message.content }]
        : [...message.content]
    const text = found.map(replyInstruction).join('\n')
    content.splice(content.findLastIndex((part) => part.type === 'tool_result') + 1, 0, {
      type: 'text',
      text
    })
    return { ...message, content }
  })
}

/** Chat-shaped models take the instructions with the system text; they do not bind thinking to it. */
export const withReplies = (system, ids) => [system, ...ids.map(replyInstruction)].join('\n')
