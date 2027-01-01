import { check, documentPath, excerpt, movablePath } from './folder.mjs'
import { DraftError, prepareDraft } from './hwpx-draft.mjs'
import { defaultFont } from './hwpx-fonts.mjs'
import { approvalFacts, references } from './approval-facts.mjs'

const paragraph = (text) => ({ type: 'paragraph', text })
const gap = () => ({ type: 'blank', lines: 1 })
const blank = '____________'
const displayName = (name) =>
  name.replace(
    /\.(?:hwpx?|txt|pdf|docx?|xlsx?|pptx?|csv|md|html|png|jpe?g|gif|heic)(?=$|[\s,;”"’')\]」』])/gi,
    ''
  )
const korean = [
  ...'가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허고노도로모보소오조초코토포호구누두루무부수우주추쿠투푸후그느드르므브스으즈츠크트프흐기니디리미비시이지치키티피히'
]

function mark(level, n, issues) {
  const letter = korean[n - 1]
  const labels = [
    `${n}.`,
    `${letter}.`,
    `${n})`,
    `${letter})`,
    `(${n})`,
    `(${letter})`,
    String.fromCodePoint(0x245f + n),
    String.fromCodePoint(0x326d + n)
  ]
  if ((level % 2 === 0 && !letter) || (level === 7 && n > 20) || (level === 8 && n > 14)) {
    issues.add(`${level}단계의 항목이 너무 많습니다. 묶음을 나눠 주세요.`)
  }
  return `${labels[level - 1]} `
}

function bodyLines(blocks, format, issues) {
  const root = { children: [] }
  const stack = [root]
  for (const [index, block] of blocks.entries()) {
    if (block?.type === 'title') {
      continue
    }
    const at = `blocks ${index + 1}번째 `
    if (!['paragraph', 'bullet', 'number'].includes(block?.type) || !block.text?.trim?.()) {
      issues.add(`${at}기안 본문은 paragraph 또는 bullet의 text에 내용을 써 주세요.`)
      continue
    }
    let level = block.level ?? (block.type === 'bullet' ? 2 : 1)
    if (!Number.isInteger(level) || level < 1 || level > 8 || level > stack.length) {
      issues.add(`${at}level은 1부터 8까지로, 상위 항목부터 차례대로 적어 주세요.`)
      level = 1
    }
    for (const line of block.text
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      if (
        /^(?:[가-힣]|\d{1,3})[.)]\s+(?!\d+\.)|^\([가-힣\d]+\)\s*|^[①-⑳㉮-㉻]|^(?:관련|수신|제목|시행일|결재선|문서\s*번호)\s*[:：]/.test(
          line
        )
      ) {
        issues.add(`${at}항목 부호와 관련·수신·제목·결재 정보는 자동입니다. 내용만 쓰세요.`)
      }
      if (/^(?:붙임|첨부)(?:\s|[:：.\d]|$)/.test(line)) {
        issues.add(
          `${at}붙임 목록은 본문에서 빼고 approval.attachments에 파일명과 부수를 적어 주세요.`
        )
      }
      const item = { text: format(line), children: [] }
      stack.length = level
      stack.at(-1).children.push(item)
      stack.push(item)
    }
  }
  if (!root.children.length) {
    issues.add('관련 다음에 올 본문을 paragraph로 써 주세요.')
  }
  function render(children, level) {
    return children.flatMap(({ text, children: sub }, i) => {
      const prefix =
        level === 1 || children.length > 1 ? mark(level, i + (level === 1 ? 2 : 1), issues) : ''
      return ['  '.repeat(level - 1) + prefix + text, ...render(sub, level + 1)]
    })
  }
  return render(root.children, 1)
}

function attachments(root, parts, files, issues, questions) {
  const seen = new Set()
  const rows = []
  for (const file of files) {
    const { name, copies = 1 } = file ?? {}
    if (
      !name ||
      typeof name !== 'string' ||
      seen.has(name) ||
      !Number.isSafeInteger(copies) ||
      copies < 1
    ) {
      issues.add('붙임은 겹치지 않는 파일 이름과 1 이상의 정수 부수로 써 주세요.')
      continue
    }
    seen.add(name)
    try {
      check(movablePath(root, parts, name), false)
    } catch {
      questions.add(`붙임으로 쓸 파일을 확인해 주세요. ‘${name}’을 찾지 못해 목록에서 뺐습니다.`)
      continue
    }
    rows.push(`${displayName(name)} ${copies}부.`)
  }
  return rows.map(
    (row, i) => (i === 0 ? '붙임  ' : '      ') + (rows.length > 1 ? `${i + 1}. ` : '') + row
  )
}

function label(text, name) {
  return new RegExp(
    `(?:^|[|\\n])[ \\t]*(?:\\d+\\.[ \\t]*)?${name}[ \\t]*[:：|][ \\t]*([^|\\r\\n]+)`
  )
    .exec(text)?.[1]
    .trim()
}

async function planText(files, parts, name) {
  if (/\.pdf$/i.test(name)) {
    return (await files.pages(parts, name)).map((p) => p.text).join('\n')
  }
  return excerpt(documentPath(files.root(), parts, name))
}

export async function saveApproval(files, parts, args, request) {
  const { name, font = defaultFont, approval = {} } = args
  const { plan, recipient = '내부결재', related, attachments: list = [] } = approval ?? {}
  const issues = new Set()
  const questions = new Set()
  const blocks = Array.isArray(args.blocks) ? args.blocks : []
  const titles = blocks.filter((b) => b?.type === 'title')
  const title = titles[0]?.text?.trim?.() ?? ''
  if (titles.length !== 1 || !title) {
    issues.add('기안 제목은 title 한 개로 써 주세요.')
  }
  if (args.replace || args.original || args.worksheet) {
    issues.add('기안은 새 파일입니다. replace, original, worksheet를 빼 주세요.')
  }
  if (!/\.hwpx$/i.test(name)) {
    issues.add('저장 이름은 .hwpx로 끝나야 합니다.')
  }
  if (typeof plan !== 'string') {
    issues.add('approval.plan에 근거 파일명 또는 자료가 없으면 빈 글자를 넣으세요.')
  }
  let source = request
  if (plan) {
    try {
      source = await planText(files, parts, plan)
    } catch (error) {
      throw new DraftError(
        '기안을 저장하지 않았습니다. approval.plan의 근거 파일을 읽을 수 없습니다. 같은 폴더의 실제 파일명과 형식을 확인해 주세요.',
        { cause: error }
      )
    }
    if (!source.trim()) {
      throw new DraftError('기안을 저장하지 않았습니다. 계획서에 읽을 수 있는 글이 없습니다.')
    }
  }
  const { format, verify } = approvalFacts(source, issues, questions)
  if (!recipient?.trim?.() || (recipient !== '내부결재' && !source.includes(recipient))) {
    issues.add('수신은 내부결재 또는 자료에서 확인한 수신자만 쓸 수 있습니다.')
  }
  const numbers = references(source)
  for (const number of references(label(source, '기안\\s*문서\\s*번호') ?? '')) {
    numbers.delete(number)
  }
  let reference =
    related ||
    label(source, '관련(?:\\s*문서)?') ||
    label(source, '문서\\s*번호') ||
    (numbers.size === 1 ? [...numbers][0] : '')
  if ([recipient, reference, title].some((value) => /[\r\n]/.test(value))) {
    issues.add('수신, 관련, 제목은 각각 한 줄로 써 주세요.')
  }
  if (
    reference &&
    reference !== plan &&
    reference !== displayName(plan ?? '') &&
    !source.includes(reference)
  ) {
    issues.add('관련 문구는 자료에 있는 그대로 옮겨 주세요.')
  }
  if (numbers.size && !references(reference).size) {
    if (numbers.size === 1) {
      reference = `${[...numbers][0]}  ${reference}`
    } else {
      issues.add('관련 문서 번호를 원문 그대로 related에 넣어 주세요.')
    }
  }
  const missingNumber = !numbers.size
  reference ||= plan
  const heading = format(title)
  const first = reference ? format(displayName(reference)) : blank
  const body = bodyLines(blocks, format, issues)
  const content = [recipient, heading, first, ...body]
  for (const line of content) {
    if (/(?:^|[\s.。])끝\s*[.。]?(?:\s|$)/.test(line)) {
      issues.add('“끝.”은 마지막에 자동으로 붙습니다. 본문에서 빼 주세요.')
    }
    if (/(?:붙임|첨부)\s*[:：]|(?:붙임|첨부).{1,150}\d+\s*부(?:\.|$)/.test(line)) {
      issues.add('붙임 목록은 본문에서 빼고 approval.attachments에 파일명과 부수를 적어 주세요.')
    }
  }
  verify(content, body)
  const missing = new Set()
  const attached = attachments(
    files.root(),
    parts,
    Array.isArray(list) ? list : [],
    issues,
    missing
  )
  if (!Array.isArray(list)) {
    issues.add('붙임은 attachments 목록으로 보내세요.')
  }
  for (const file of missing) {
    questions.add(file)
    if (issues.size) {
      issues.add(file)
    }
  }
  if (!attached.length && body.some((line) => /붙임과 같이|붙임 참조|붙임 파일/.test(line))) {
    issues.add(
      '붙임을 가리키는 말이 있지만 확인된 파일이 없습니다. 실제 붙임을 지정하거나 그 말을 빼 주세요.'
    )
  }
  const last = attached.length ? attached : body
  if (last.length) {
    last[last.length - 1] += '  끝.'
  }
  const lines = [`수신  ${recipient}`, `제목  ${heading}`, `1. 관련: ${first}`, ...body]
  if (attached.length) {
    lines.push('', ...attached)
  }
  const draft = lines.map((text, i) =>
    !text ? gap() : i === 1 ? { type: 'heading', text } : paragraph(text)
  )
  draft.push(
    gap(),
    paragraph(`결재선    ${blank}`),
    paragraph(`문서 번호    ${blank}      시행일    ${blank}`)
  )
  prepareDraft(draft, false, '', { issues: [...issues], font })
  const result = files.hwpx(parts, name, draft, false, false, font, true)
  const copy = lines.join('\n')
  const tell = [
    ...(copy.length <= 1000 ? ['붙여넣을 글', '```', copy, '```'] : []),
    '문서 번호와 시행일은 업무 시스템에서 확인하세요.',
    ...questions,
    ...(missingNumber ? ['관련 공문이 있으면 번호를 알려 주세요.'] : [])
  ].join('\n')
  return { result, tell }
}
