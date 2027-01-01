import { lessonSource } from './lesson-library.mjs'
import { makeQuiz, quizSummary } from './quiz.mjs'
import { makeSlides, slideSummary } from './slides.mjs'
import { isPaged, pageAnswer } from './page-reader.mjs'
import { checkCitations } from './citations.mjs'
import { createDrafts } from './hwpx-source.mjs'
import { DraftError } from './hwpx-draft.mjs'
import { turnForm } from './hwpx-tools.mjs'
import { scenes } from './scenes.mjs'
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
    return (await run('inspect', parts, false, [], word)).filter((x) => x.text?.includes(word))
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
  async function write({ row, signal }, args, parts, run, record, permitted, declined, turn) {
    if (!teacher && args.replace === true) {
      throw new Error('원본을 보관하도록 다른 이름의 새 한글 문서로 만들어 주세요.')
    }
    standards?.check(args)
    const { name, worksheet } = args
    if (args.approval !== undefined) {
      const { result, tell } = await record(
        'approval',
        '만듦',
        parts,
        args,
        args.approval?.plan ? '' : (sources.get(signal) ?? '')
      )
      filesChanged()
      return { result, name, folders: parts, tell }
    }
    const namedDraft = /기안(?:문|서)?(?:[ _-]*\(?초안\)?)?\.hwpx$/i.test(name)
    const internal =
      Array.isArray(args.blocks) &&
      args.blocks.some((b) => /^수신\s*[:：]?\s*내부결재\s*$/.test(b?.text))
    if (!args.original && !args.replace && (namedDraft || internal)) {
      throw new DraftError(
        '기안은 approval에 plan(근거 파일명, 없으면 빈 글자)을 넣고 title과 본문만 보내세요. 관련·부호·붙임·끝은 자동입니다.'
      )
    }
    const { blocks, font, tell, saved } = await drafts.check(
      args,
      sources.get(signal) ?? '',
      signal,
      (original) => run('hwpxSource', parts, original),
      (draft, family) => run('hwpxPreview', parts, name, draft, worksheet, family)
    )
    function complete() {
      const changes = saved()
      if (turn && (changes.length || turn.documentChanges)) {
        turn.documentChanges ??= new Map()
        turn.documentChanges.set([...parts, name].join(' / '), changes)
      }
    }
    if (args.replace !== true) {
      const result = await record('hwpx', '만듦', parts, name, blocks, false, worksheet, font)
      complete()
      filesChanged()
      return { result, name, folders: parts, tell }
    }
    const change = await run('hwpx', parts, name, blocks, true, worksheet, font)
    if (!(await permitted({ ...change, category: [row.name, ...parts].join(' / ') }, change))) {
      return declined
    }
    const result = await record('apply', '고침', change)
    if (turn && scenes.fill) {
      turnForm(turn, parts, name).check = true
    }
    complete()
    return [`${result}${change.tables}`, tell].filter(Boolean).join('\n')
  }
  return { sources, rememberMessages, verifyCitations, read, search, write, change: changeDocument }
}

async function savedLesson(result, name, text, inspectLesson, first) {
  if (!text || !/\.html$/i.test(name)) {
    return result
  }
  try {
    const report = await inspectLesson(text)
    if (!report) {
      return result
    }
    if (!first) {
      return `${report} 추가 자동 수정 없이 결과를 알려 주세요.`
    }
    return report.startsWith('저장했습니다. 화면 검사에서')
      ? `${report} 문제가 맞으면 school_replace로 한 번만 고쳐 주세요.`
      : report
  } catch {
    return `${result} 화면 검사를 마치지 못했습니다.`
  }
}

async function changeDocument({
  tool,
  args,
  row,
  parts,
  run,
  record,
  permitted,
  declined,
  pictures,
  inspectLesson,
  signal,
  alive
}) {
  if (tool === 'school_create') {
    const addExtension =
      typeof args.name === 'string' &&
      !!args.name.trim() &&
      !args.name.includes('.') &&
      typeof args.text === 'string' &&
      /^\s*(?:<!doctype\s+html\s*>|<html(?:\s|>))/i.test(args.text)
    if (addExtension) {
      args = { ...args, name: `${args.name}.html` }
    }
    if (pictures && /\.html$/i.test(args.name)) {
      args.text = await pictures.embed(row, args.text, signal)
    }
    const result = await record('create', '만듦', parts, args.name, args.text)
    const report = await savedLesson(result, args.name, args.text, inspectLesson, true)
    return addExtension
      ? `${report} 파일 이름에 .html을 붙여 ${args.name}으로 저장했습니다.`
      : report
  }
  let lesson
  let oldText
  const slides = tool === 'school_slides'
  if (tool === 'school_quiz' || slides) {
    if (args.replace === true || (!slides && args.append === true)) {
      oldText = await run('preview', parts, args.name)
    }
    const { html, data } = slides ? makeSlides(args, oldText) : makeQuiz(args, oldText)
    const issue = await inspectLesson(html, true)
    if (issue !== 'ok') {
      throw new Error(issue || '수업틀 검사를 시작할 수 없습니다. 다시 열어 주세요.')
    }
    if (!alive()) {
      throw new Error('대화 연결이 끊겨 작업을 중단했습니다.')
    }
    lesson = {
      name: args.name,
      folders: parts,
      count: data.count,
      ...(slides ? {} : { large: data.large, enlarged: data.enlarged }),
      mode: data.mode,
      checked: '두 화면 검사 통과'
    }
    if (oldText === undefined) {
      await record('create', '만듦', parts, args.name, html)
      return lesson
    }
    args = { ...args, text: html }
  }
  if (pictures && tool === 'school_replace' && /\.html$/i.test(args.name)) {
    args.text = await pictures.embed(row, args.text, signal)
  }
  const change = await run(
    'prepare',
    tool === 'school_delete' ? 'delete' : 'replace',
    parts,
    args.name,
    args.text
  )
  if (lesson && change.before !== oldText) {
    throw new Error('수업 자료가 바뀌었습니다. 다시 읽고 요청해 주세요.')
  }
  const request = { ...change, category: [row.name, ...parts].join(' / ') }
  if (/\.html$/i.test(change.name) && !lesson) {
    request.before = lessonSource(change.before)
    if (change.after) {
      request.after = lessonSource(change.after)
    }
  }
  if (lesson) {
    const summarize = slides ? slideSummary : quizSummary
    request.before = summarize(change.before)
    request.after = `수업틀 전체를 다시 만듭니다. 직접 바꾼 화면은 사라질 수 있습니다.\n${summarize(change.after)}`
  }
  if (!(await permitted(request, change))) {
    return declined
  }
  const result = await record('apply', change.action === 'replace' ? '고침' : '지움', change)
  if (lesson) {
    return lesson
  }
  return tool === 'school_replace'
    ? savedLesson(result, change.name, change.after, inspectLesson, false)
    : result
}
