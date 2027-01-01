import { isPaged, pageAnswer } from './page-reader.mjs'
import { checkCitations } from './citations.mjs'
import { createDrafts } from './hwpx-source.mjs'
import { sourceText } from './print-fields.mjs'

export function createDocumentTools(
  { folders, catalog, binding, rootOf },
  { teacher, standards, filesChanged }
) {
  const sources = new WeakMap()
  const drafts = createDrafts()
  function rememberMessages(signal, messages) {
    sources.set(signal, sourceText(messages))
    drafts.replay(signal, messages)
  }
  const references = new Map()
  async function verifyCitations(text) {
    const documents = []
    for (const { id, parts, name } of references.values()) {
      try {
        const row = binding(id)
        const pages = await folders.run(rootOf(row), 'pages', [parts, name])
        if (catalog.byBot(row.botId)?.id === row.id) {
          documents.push({ name, pages })
        }
      } catch {
        continue
      }
    }
    return checkCitations(text, documents)
  }

  async function search(run, parts, word) {
    if (typeof word !== 'string' || !word.trim() || /[\\/]|[.]{2}|:/.test(word)) {
      throw new Error(
        '찾을 낱말이 올바르지 않습니다. 경로나 기호 대신 문서에 있는 낱말을 넣어 주세요.'
      )
    }
    return (await run('inspect', parts)).filter((x) => x.text?.includes(word))
  }
  async function read({ row, signal }, args, parts, run) {
    if (!isPaged(args.name)) {
      return run('read', parts, args.name, args.offset)
    }
    const pages = await run('pages', parts, args.name)
    const others = Array.from(references.values(), (x) => x.name)
    const reply = pageAnswer(args.name, pages, args, others)
    const key = JSON.stringify([row.id, parts, args.name])
    if (/\.hwpx?$/i.test(args.name)) {
      await drafts.advise(reply, sources.get(signal) ?? '', signal, parts, () =>
        run('hwpxHints', parts, args.name)
      )
    }
    references.set(key, { id: row.id, parts, name: args.name })
    if (references.size > 12) {
      references.delete(references.keys().next().value)
    }
    return reply
  }
  async function write({ row, signal }, args, parts, run, record, permitted, declined) {
    if (!teacher && args.replace === true) {
      throw new Error('원본을 보관하도록 다른 이름의 새 한글 문서로 만들어 주세요.')
    }
    standards?.check(args)
    const { name, worksheet } = args
    const { blocks, font, tell, saved } = await drafts.check(
      args,
      sources.get(signal) ?? '',
      signal,
      (original) => run('hwpxSource', parts, original),
      (draft, family) => run('hwpxPreview', parts, name, draft, worksheet, family)
    )
    if (args.replace !== true) {
      const result = await record('hwpx', '만듦', parts, name, blocks, false, worksheet, font)
      saved()
      filesChanged()
      return { result, name, folders: parts, tell }
    }
    const change = await run('hwpx', parts, name, blocks, true, worksheet, font)
    if (!(await permitted({ ...change, category: [row.name, ...parts].join(' / ') }))) {
      return declined
    }
    const result = await record('apply', '고침', change)
    saved()
    return [`${result}${change.tables}`, tell].filter(Boolean).join('\n')
  }
  return { sources, rememberMessages, verifyCitations, read, search, write }
}
