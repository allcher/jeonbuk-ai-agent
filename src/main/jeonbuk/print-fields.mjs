const identity = '학년 ______    반 ______    번호 ______    이름 __________________'
// “인원 확인 후 출발” is something people do; only a note about filling the page in is refused.
const editorial =
  /확정\s*후\s*(?:입력|기입|안내|확인|작성)|표시가\s*없는\s*내용은\s*확정|[[【]\s*확정\s*[\]】]|(?:인원|시각|장소|날짜|연도|요일|일정|인솔자|기한)\s*확인\s*(?:필요|후\s*(?:$|[)）\]】.,·]|(?:추후\s*)?(?:입력|기입|기재|작성|적(?:기|어|을)|안내|공지|알림|알려|통보|통지|확정|결정|추가|수정|변경)))|(?:입력|기입)(?:해\s*주세요|하세요|바랍니다)|[（(][^()\n]{0,32}(?:기입|입력|확인 필요)[）)]/g
const personal = (s) =>
  /이름|성명/.test(s) &&
  !s.replace(/학년|학급|반|번호|이름|성명|번|학생|[0-9\s_·:：()[\]□（）]/gu, '')
const wire = (line) =>
  line
    .replace(/(?<!\d)[:：]\s*[~∼～]\s*[:：](?!\d)/gu, '____:____ ~ ____:____')
    .replace(/[（(]\s*[）)]/gu, '(__________)')
const field = (value) => value.split(/\r?\n/).map(wire).join('\n')

function checkEditorial(block, report) {
  const cells =
    block.type === 'table'
      ? [block.headers, ...block.rows].flatMap((row, index) =>
          row.map((value, col) => [
            value,
            `${index ? `rows ${index}번째 행` : 'headers'} ${col + 1}번째 칸의 `
          ])
        )
      : [[block.text ?? '', '']]
  for (const [value, place] of cells) {
    for (const [found] of value.matchAll(editorial)) {
      report(
        block,
        `${place}“${found}”라는 말은 작성용 안내로 보입니다. 미정이면 빼거나 ____로 바꾸고, 읽는 사람이 실제로 할 일이면 “확인하고”, “적어 주세요”처럼 바꿔 쓰세요.`
      )
    }
  }
}

export function printable(blocks, worksheet, name, report) {
  const title = blocks.find((b) => b.type === 'title')?.text ?? ''
  const notice = /통신문|안내문|동의서|회신서/.test(title + name)
  const result = []
  let needsReply = false
  let reply
  for (const block of blocks) {
    checkEditorial(block, report)
    if (block.type === 'reply') {
      if (reply || block !== blocks.at(-1) || block.text.length > 40) {
        report(
          block,
          '회신란은 문서 마지막에 reply 한 개만 두고 기한 또는 밑줄만 40자 안으로 적어 주세요.'
        )
      }
      reply = field(block.text)
      continue
    }
    if (block.type === 'table') {
      const headers = block.headers.map(field)
      const rows = block.rows.map((row) => row.map(field))
      if (notice && /회신|동의서|신청서/.test([headers, ...rows].join(' '))) {
        needsReply = true
      }
      result.push({ ...block, headers, rows })
      continue
    }
    if (
      !['heading', 'paragraph', 'title', 'number', 'bullet', 'check', 'signature'].includes(
        block.type
      )
    ) {
      result.push(block)
      continue
    }
    const text = field(block.text)
    if (notice && /회신|동의서|신청서|참[가여]\s*여부/.test(text)) {
      needsReply = true
    }
    if (['heading', 'paragraph'].includes(block.type) && personal(text)) {
      if (!worksheet) {
        result.push({ type: 'paragraph', text: identity })
      }
      continue
    }
    result.push({ ...block, text })
  }
  if (worksheet) {
    result.splice(result[0]?.type === 'title' ? 1 : 0, 0, { type: 'paragraph', text: identity })
  }
  if (needsReply && !reply) {
    report(
      undefined,
      '통신문에 회신란이 필요합니다. 직접 만든 절취선·신청란·보호자 서명 대신 맨 끝에 reply 조각을 넣고 text에 회신 기한이나 밑줄만 쓰세요.'
    )
  }
  if (reply) {
    if (
      result.some(
        (b) =>
          /자르는\s*선|절취선/.test(b.text) ||
          (b.type === 'signature' && /부모|보호자/.test(b.text))
      )
    ) {
      report(
        undefined,
        'reply가 자르는 선과 보호자 서명을 넣습니다. 중복된 선과 보호자 서명을 빼 주세요.'
      )
    }
    result.push(
      {
        type: 'paragraph',
        text: '------------------------ 자르는 선 ------------------------',
        replyStart: true
      },
      { type: 'heading', text: '참가 여부 회신서' },
      { type: 'paragraph', text: `학생   ${identity}` },
      { type: 'paragraph', text: '□ 참가합니다.          □ 참가하지 않습니다.' },
      { type: 'paragraph', text: `회신 기한    ${reply}` },
      { type: 'signature', text: '보호자' }
    )
  }
  return result
}

export function sourceText(messages) {
  const ids = new Set()
  const parts = []
  for (const message of messages ?? []) {
    if (typeof message.content === 'string' && message.role === 'user') {
      parts.push(message.content)
    }
    if (!Array.isArray(message.content)) {
      continue
    }
    for (const block of message.content) {
      if (
        message.role === 'assistant' &&
        block.type === 'tool_use' &&
        ['school_read', 'school_inbox', 'school_search'].includes(block.name)
      ) {
        ids.add(block.id)
      }
      if (message.role !== 'user') {
        continue
      }
      if (block.type === 'text') {
        parts.push(block.text)
      }
      if (block.type === 'tool_result' && ids.has(block.tool_use_id) && !block.is_error) {
        parts.push(JSON.stringify(block.content))
      }
    }
  }
  return parts.join(' ')
}

// A unit or field label gives the answer's kind. A particle on its own does not.
const looseField =
  /(?:_{3,}|[（(]\s{2,}[）)])\s*(?:으로|로|에서|에|에게|을|를|이|가|은|는|와|과|부터|까지)(?=\s|[.,!?]|$)/gu

function checkFields(blocks, original, report) {
  for (const block of blocks) {
    const lines = block.type === 'table' ? block.rows.flat() : [block.text]
    for (const line of lines) {
      if (typeof line !== 'string' || original?.includes(line)) {
        continue
      }
      for (const { index } of line.matchAll(looseField)) {
        if (/[:：）)]$/u.test(line.slice(0, index).trimEnd())) {
          continue
        }
        report(
          block,
          `‘${line.slice(Math.max(0, index - 24), index + 36)}’의 빈칸에 무엇을 쓸지 모호합니다. 빈칸 옆 괄호에 항목 이름을 적어 주세요.`
        )
      }
    }
  }
}

export function sourceIssues(blocks, name, source, report, worksheet, original) {
  if (!worksheet) {
    checkFields(blocks, original, report)
  }
  const title = blocks.find((b) => b.type === 'title')?.text
  if (!/계획서|통신문|안내문|동의서/.test(String(title) + name)) {
    return
  }
  const known = source.replace(/\s+/g, '')
  let list = false
  for (const b of blocks) {
    if (b.type === 'heading') {
      list = /준비물|지참물|비용\s*포함/.test(b.text)
    }
    const lines = b.type === 'table' ? b.rows.map((r) => r.join(' ')) : [b.text]
    for (const line of lines) {
      if (typeof line !== 'string') {
        continue
      }
      if (!list && !/준비물|지참물|준비해|지참|준비하|챙겨|포함|가져오|가져와|착용해/.test(line)) {
        continue
      }
      const items =
        line.match(
          /도시락|물병|생수|필기도구|필기구|우산|우비|운동화|모자|간식|입장료|교통비|차량비|버스비|보험료|식비|식사비|체험비|보험\s*서류/g
        ) ?? []
      const added = items.filter((item) => !known.includes(item.replace(/\s+/g, '')))
      if (added.length) {
        report(
          b,
          `부탁이나 읽은 원문에서 확인되지 않는 준비물 또는 비용 내역이 있습니다(${[...new Set(added)].join(', ')}). 임의로 추가한 항목은 빼고 원문과 대조해 주세요.`
        )
      }
    }
  }
}
