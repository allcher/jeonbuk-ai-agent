import { z } from 'zod'
import {
  externalTool,
  malformed,
  schemaForBot,
  textResult,
  toolId,
  ToolProblem,
  type Entry
} from './protocol'

const supported = {
  list_items: ['학교 할 일 보기', '확인하여 목록에 올린 연습용 할 일과 일정을 봅니다.'],
  save_candidate: [
    '학교 할 일 후보 담기',
    '연습용 할 일이나 일정을 확인 전 후보로 저장합니다. 발신자는 역할이나 부서로, 마감이 없으면 빈칸으로 적습니다.'
  ],
  search_guides: [
    '학교 안내 글 찾기',
    '연습 안내 글에서 검색어가 있는 문장과 파일 이름을 찾습니다.'
  ]
}

export function schoolEntries(tools: unknown[]): Entry[] {
  const found = new Map<string, Entry>()
  for (const raw of tools) {
    const parsed = externalTool.safeParse(raw)
    if (!parsed.success || !Object.hasOwn(supported, parsed.data.name)) {
      continue
    }
    const { name, inputSchema } = parsed.data
    if (found.has(name)) {
      throw new ToolProblem(malformed)
    }
    const [title, purpose] = supported[name as keyof typeof supported]
    const changes = name === 'save_candidate'
    found.set(name, {
      source: 'school',
      suite: 'practice',
      name,
      id: toolId('school', 'practice', name),
      title,
      purpose,
      changes,
      confirm: changes,
      destination: '이 컴퓨터의 학교 연습 자료',
      inputSchema: schemaForBot(inputSchema)
    })
  }
  if (!found.size) {
    throw new ToolProblem('연결할 수 있는 학교 도구가 없습니다. 도구 폴더를 확인해 주세요.')
  }
  return [...found.values()]
}

const list = z.object({
  ok: z.literal(true),
  version: z.literal(2),
  admin: z.literal(false),
  items: z.array(
    z.object({
      title: z.string().min(1),
      due: z.string(),
      dueTime: z.string(),
      author: z.string(),
      place: z.string(),
      memo: z.string(),
      canEdit: z.literal(false)
    })
  )
})
const receipt = z.object({
  id: z.string().uuid(),
  revision: z.number().int().positive(),
  status: z.enum(['pending', 'listed'])
})
const guides = z.object({
  matches: z
    .array(z.object({ source: z.string(), line: z.number().int().positive(), text: z.string() }))
    .max(20)
})

export function schoolResult(name: string, result: Record<string, unknown>) {
  if (result.isError) {
    throw new ToolProblem(
      '학교 도구가 처리하지 못했습니다. 입력 내용과 이전에 담은 후보를 확인해 주세요.'
    )
  }
  try {
    if (!Array.isArray(result.content) || result.content.length !== 1) {
      throw new ToolProblem(malformed)
    }
    const data: unknown = JSON.parse(textResult(result))
    if (name === 'list_items') {
      return (
        list
          .parse(data)
          .items.map((item) =>
            [
              item.title,
              [item.due, item.dueTime].filter(Boolean).join(' '),
              item.author,
              item.place,
              item.memo
            ]
              .filter(Boolean)
              .join(' · ')
          )
          .join('\n') || '목록에 올린 학교 할 일이 없습니다. 확인 전 후보는 여기 보이지 않습니다.'
      )
    }
    if (name === 'save_candidate') {
      const { status, id, revision } = receipt.parse(data)
      const message =
        status === 'pending'
          ? '학교 할 일 후보로 담았습니다. 연습 목록에 넣기 전 학교 도구에서 직접 확인하세요.'
          : '이미 연습 목록에 올린 항목입니다.'
      return `${message}\n후보 번호 ${id} · 버전 ${revision}`
    }
    if (name === 'search_guides') {
      return (
        guides
          .parse(data)
          .matches.map((item) => `${item.source} · ${item.line}줄\n${item.text}`)
          .join('\n\n') || '검색어가 들어 있는 안내 글이 없습니다.'
      )
    }
  } catch {
    throw new ToolProblem(malformed)
  }
  throw new ToolProblem(malformed)
}
