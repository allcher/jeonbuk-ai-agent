import { onTeam, settleRecords } from './workroom.mjs'
import { describe } from './team.mjs'
import { join } from 'node:path'
import { sortingRoot } from './arrange.mjs'
import { createSorting } from './intake.mjs'
import { scenes } from './scenes.mjs'
import { commandRoot } from './command-backup.mjs'
import { createCommandKeeper } from './command-keeper.mjs'
import { hwpxEditState, runHwpxTool, undoHwpxEdit } from './hwpx-tools.mjs'
import { schoolWorkroom } from './workroom-root.mjs'
import { createDelegations } from './delegation.mjs'
import { createPictureStudio } from './picture-studio.mjs'
import { randomUUID } from 'node:crypto'
import { isPaged, pageAnswer } from './page-reader.mjs'
import { checkCitations } from './citations.mjs'
import { createDrafts } from './hwpx-source.mjs'
import { Activity } from './activity.mjs'
import { lessonSource } from './lesson-library.mjs'
import { createPost, MailLimit } from './post.mjs'
import { FolderCatalog } from './catalog.mjs'
import { EngineTickets } from './tickets.mjs'
import { makeQuiz, quizSummary } from './quiz.mjs'
import { makeSlides, slideSummary } from './slides.mjs'
import { createStandards } from './standards/selection.mjs'

const readonly = new Set(['school_list', 'school_search', 'school_read', 'school_inbox'])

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
export function createWorkspaces({
  hwpxRepo,
  teacher = true,
  nativeWorkspace,
  profile,
  folders,
  sessionBot,
  lookup,
  approve,
  requireKey,
  media,
  filesChanged = () => {},
  shop,
  inspectLesson
}) {
  const mailLimit = new MailLimit(profile)
  const activity = new Activity(profile)
  const catalog = new FolderCatalog(profile)
  const sortingProfile = teacher ? profile : join(profile, 'orca-sorting')
  const pictures = media
    ? createPictureStudio({ ...media, profile, folders, binding, teacher })
    : undefined
  const delegations = createDelegations(activity, profile, undefined, filesChanged)
  const post = createPost(catalog, activity, mailLimit, delegations)
  const standards = teacher && scenes.standards ? createStandards(filesChanged) : undefined
  const sources = new WeakMap()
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
  const scans = new WeakMap()
  const drafts = createDrafts()
  const turns = new WeakMap()
  function turn(signal, id) {
    let current = turns.get(signal)
    if (!current || current.id !== id) {
      if (current) {
        current.release()
      }
      current = { id, changed: false }
      const release = () => {
        const active = turns.get(signal)
        signal.removeEventListener('abort', release)
        if (active) {
          delegations.ended(active)
          turns.delete(signal)
        }
      }
      current.release = release
      signal.addEventListener('abort', release, { once: true })
      turns.set(signal, current)
    }
    return current
  }
  let membership = new AbortController()
  const sorting =
    teacher && scenes.sort
      ? createSorting(catalog, folders, activity, filesChanged, () => membership.signal)
      : undefined
  const keeper = createCommandKeeper({ profile: sortingProfile, folders, filesChanged })
  const settled = teacher ? settleRecords(catalog, folders) : Promise.resolve()
  void settled
    .catch((error) =>
      console.warn('[school] undo records of renamed folders are checked again later', error)
    )
    .then(keeper.settleLeft)
  const tickets = new EngineTickets(catalog, sessionBot, teacher ? undefined : lookup)
  function binding(id) {
    const row = catalog.rows().find((r) => r.id === id)
    if (!row) {
      throw new Error('목록에서 작업할 폴더를 다시 골라 주세요.')
    }
    return row
  }
  function rootOf(row) {
    const root = row.role === 'assistant' ? catalog.data.intake : row.root
    if (!root) {
      throw new Error('먼저 정리할 파일 폴더를 준비해 주세요.')
    }
    return root
  }
  async function candidate(path) {
    const root = await folders.verify(path)
    return { root, name: catalog.candidate(root) }
  }
  async function attach(path, botId) {
    const { root } = await candidate(path)
    const bot = lookup(botId)
    if (!bot || bot.agent !== 'opencode') {
      throw new Error('연결할 폴더봇을 찾지 못했습니다. 다시 추가해 주세요.')
    }
    await folders.run(root, 'adoptOriginals')
    return catalog.attach(root, bot)
  }
  function remove(id) {
    const row = catalog.remove(id)
    membership.abort()
    membership = new AbortController()
    delegations.stop(row.botId)
    tickets.remove(row.botId)
    shop?.remove(row)
    return row
  }
  function hwpxState(id) {
    if (!teacher) {
      throw new Error('이 대화에서는 한글 문서를 고칠 수 없습니다.')
    }
    return hwpxEditState({ id, profile, catalog, folders, signal: membership.signal })
  }
  async function undo(id) {
    if (teacher && typeof id === 'string' && id.startsWith('hwpx:')) {
      return undoHwpxEdit({
        id,
        profile,
        catalog,
        folders,
        signal: membership.signal,
        activity,
        filesChanged
      })
    }
    const savedRoot = commandRoot(sortingProfile, id)
    if (savedRoot) {
      if (teacher) {
        const roots = [
          schoolWorkroom(),
          catalog.data.intake,
          ...catalog.data.folders.map((row) => row.root)
        ]
        const own = catalog.rows().some((row) => {
          const folder = lookup(row.botId)?.folder
          return folder && join(profile, 'bots', folder) === savedRoot
        })
        if (!own && !roots.includes(savedRoot)) {
          throw new Error('보관할 때 쓰던 작업 폴더를 먼저 열어 주세요.')
        }
      } else {
        nativeWorkspace(savedRoot)
      }
      const result = await folders.run(savedRoot, 'commandRestore', [id], membership.signal)
      filesChanged()
      activity.record(
        '선생님',
        `${result.work} 되돌림`,
        `${result.files.filter((f) => f.restored).length}개 확인`
      )
      return result
    }
    const root = teacher
      ? rootOf(catalog.data.assistant)
      : nativeWorkspace(sortingRoot(sortingProfile, id))
    const result = await folders.run(
      root,
      'undo',
      [id, teacher ? catalog.data.folders : []],
      membership.signal
    )
    filesChanged()
    activity.record(
      '선생님',
      '정리 되돌림',
      `${result.files.filter((f) => f.restored).length}개 복원`
    )
    return result
  }
  async function operate(ticket, tool, args, alive, requestSignal) {
    const lease = tickets.require(ticket)
    const { row, signal } = lease
    const current = turns.get(signal)
    const commands = tickets.commands(ticket)
    function changed() {
      if (current) {
        current.changed = true
      }
    }
    if (tool === 'school_mail') {
      return post(lease, args, current, requestSignal)
    }
    if (tool === 'school_team') {
      const team = []
      for (const r of catalog.rows().filter(onTeam)) {
        const entry = { name: r.name, role: r.role, me: r.id === row.id }
        if (row.role === 'assistant' && r.role === 'folder') {
          const detail = await describe(r, folders, requestSignal ?? signal)
          tickets.require(ticket)
          if (catalog.byBot(r.botId)?.id !== r.id) {
            continue
          }
          const busy =
            tickets.busy(r.botId) ||
            delegations.items().some((item) => item.folder === r.id && item.state === 'working')
          team.push({ ...entry, ...detail, status: busy ? '일하는 중' : '대기 중' })
        } else {
          team.push(entry)
        }
      }
      return team
    }
    if (tool === 'school_history') {
      return activity.recent()
    }
    if (standards && tool === 'school_standards') {
      return standards.ask(lease, current, args.query, requestSignal)
    }
    const parts = args.folders ?? []
    const root = teacher ? rootOf(row) : nativeWorkspace(lease.workspace)
    const run = (method, ...values) => folders.run(root, method, values, requestSignal ?? signal)
    const declined = '선생님의 승인이 없어 파일을 그대로 두었습니다. 다시 요청하지 마세요.'
    async function permitted(request) {
      if (catalog.data.askChanges && !(await approve(request, requestSignal ?? signal))) {
        return false
      }
      tickets.require(ticket)
      requireKey()
      if (!alive()) {
        throw new Error('대화 연결이 끊겨 작업을 중단했습니다.')
      }
      return true
    }
    if (shop && tool.startsWith('shop_')) {
      return shop.run({ ...lease, requestSignal }, tool, args, async (name, text, previousHash) => {
        tickets.require(ticket)
        requireKey()
        const saved = await run('cartReport', name, text, previousHash)
        changed()
        activity.record(
          row.name,
          saved.updated ? '장바구니 표 갱신' : '장바구니 표 만듦',
          saved.name
        )
        return saved
      })
    }
    if (tool === 'school_sort') {
      if (!sorting) {
        throw new Error('지금은 파일 정리를 쓸 수 없어요.')
      }
      return sorting.start(row, requestSignal ?? signal, current)
    }
    if (
      teacher &&
      schoolWorkroom() &&
      tool === 'school_move' &&
      (row.role === 'assistant' || args.choices)
    ) {
      throw new Error('작업실 정리는 정리할 파일 폴더에서 한 번에 해 주세요.')
    }
    if (tool === 'school_move') {
      if (!teacher || row.role === 'assistant') {
        const scan = scans.get(signal)
        if (!scan || scan.root !== root || scan.membership !== membership) {
          throw new Error(
            '정리할 파일과 받는 폴더 목록을 다시 확인해 주세요. 먼저 school_inbox를 부르세요.'
          )
        }
        scans.delete(signal)
        if (
          !teacher &&
          (!Array.isArray(args.choices) || args.choices.some((item) => item?.recipient))
        ) {
          throw new Error('지금 폴더 안에서 나눌 분류 이름을 넣어 주세요.')
        }
        if (teacher && catalog.data.askChanges && Array.isArray(args.choices)) {
          const preview = args.choices.filter((item) => item?.recipient || item?.group)
          if (
            preview.some(
              (item) =>
                !scan.batch.files.some((f) => f.name === item.name) ||
                (item.recipient &&
                  !catalog.data.folders.some((target) => target.name === item.recipient)) ||
                (item.group && (typeof item.group !== 'string' || /[\\/:]|[.]{2}/.test(item.group)))
            )
          ) {
            throw new Error('그 폴더를 추가하면 할 수 있습니다.')
          }
          if (
            preview.length &&
            !(await permitted({
              id: randomUUID(),
              name: `${preview.length}개`,
              category: '정리할 파일',
              action: 'move',
              before: preview
                .map((item) => `${item.name} → ${item.recipient || item.group}`)
                .join('\n')
            }))
          ) {
            return declined
          }
          if (scan.membership !== membership) {
            throw new Error('작업 폴더 목록이 달라졌습니다. 다시 확인해 주세요.')
          }
        }
        const result = await folders.run(
          root,
          'arrange',
          [scan.batch, args.choices, teacher ? catalog.data.folders : []],
          AbortSignal.any([signal, membership.signal])
        )
        filesChanged()
        for (const file of result.files) {
          if (file.location) {
            changed()
            activity.record(row.name, '옮김', `${file.name} → ${file.location}`)
          }
        }
        return result.remaining
          ? {
              files: result.files,
              remaining: result.remaining,
              notice: `남은 파일 ${result.remaining}개입니다. 한 번 더 누르면 이어서 정리합니다.`
            }
          : result.files
      }
      let expected
      if (catalog.data.askChanges) {
        expected = await run('prepareMove', parts, args.name, args.destination)
        if (
          !(await permitted({
            id: randomUUID(),
            name: args.name,
            category: row.name,
            action: 'move',
            before: `${[row.name, ...parts, args.name].join(' / ')} → ${[row.name, ...args.destination].join(' / ')}`
          }))
        ) {
          return declined
        }
      }
      const result = await run('relocate', parts, args.name, args.destination, expected)
      changed()
      activity.record(
        row.name,
        '옮김',
        `${[...parts, args.name].join(' / ')} → ${[row.name, ...args.destination].join(' / ')}`
      )
      return result
    }
    if (row.role === 'assistant' && !readonly.has(tool)) {
      throw new Error(
        '비서는 정리할 파일을 읽고 넘길 수 있습니다. 다른 작업은 해당 폴더봇에게 부탁해 주세요.'
      )
    }
    async function record(method, action, ...values) {
      const result = await run(method, ...values)
      changed()
      activity.record(row.name, action, [...parts, args.name].join(' / '))
      if (action === '만듦' || action === '고침') {
        delegations.saved(row, parts, args.name, current)
        commands?.fileSaved([...parts, args.name].join(' / '))
      } else if (action === '지움') {
        commands?.fileGone([...parts, args.name].join(' / '))
      }
      return result
    }
    switch (tool) {
      case 'school_hwpx_find':
      case 'school_hwpx_edit':
        if (!teacher || !scenes.edit) {
          throw new Error('이 대화에서는 한글 문서를 고칠 수 없습니다.')
        }
        return runHwpxTool({
          repo: hwpxRepo,
          tool,
          root,
          row,
          args,
          parts,
          run,
          permitted,
          record,
          signal: requestSignal ?? signal
        })
      case 'school_image': {
        if (!pictures) {
          throw new Error('그림 기능을 준비하지 못했습니다. 앱을 다시 열어 주세요.')
        }
        const result = await pictures.request(row, args, requestSignal ?? signal, mailLimit.turn)
        if (result?.name) {
          changed()
          activity.record(row.name, '그림 만듦', result.name)
          delegations.saved(row, [], result.name, current)
          commands?.fileSaved(result.name)
        }
        return result
      }
      case 'school_assessment':
        if (!standards) {
          throw new Error('평가 자료 만들기는 아직 쓸 수 없어요.')
        }
        return standards.make(
          lease,
          current,
          args,
          () => run('status', []),
          (file) => operate(ticket, 'school_hwpx', file, alive, requestSignal)
        )
      case 'school_list':
        return (await run('status', parts)).files
      case 'school_inbox': {
        if (teacher && (row.role !== 'assistant' || parts.length)) {
          return run('inspect', parts)
        }
        const { files, remaining, previous } = await run('scan')
        scans.set(signal, {
          root,
          membership,
          batch: {
            remaining,
            previous,
            files: files.map(({ name, hash, reason, nameOnly }) => ({
              name,
              hash,
              reason,
              nameOnly
            }))
          }
        })
        for (const page of files) {
          delete page.hash
        }
        return files
      }
      case 'school_search':
        if (
          typeof args.word !== 'string' ||
          !args.word.trim() ||
          /[\\/]|[.]{2}|:/.test(args.word)
        ) {
          throw new Error(
            '찾을 낱말이 올바르지 않습니다. 경로나 기호 대신 문서에 있는 낱말을 넣어 주세요.'
          )
        }
        return (await run('inspect', parts)).filter((x) => x.text?.includes(args.word))
      case 'school_read': {
        if (!isPaged(args.name)) {
          return run('read', parts, args.name, args.offset)
        }
        const pages = await run('pages', parts, args.name)
        const others = Array.from(references.values(), (x) => x.name)
        const reply = pageAnswer(args.name, pages, args, others)
        const key = JSON.stringify([row.id, parts, args.name])
        references.set(key, { id: row.id, parts, name: args.name })
        if (references.size > 12) {
          references.delete(references.keys().next().value)
        }
        return reply
      }
      case 'school_create': {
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
          args.text = await pictures.embed(row, args.text, requestSignal ?? signal)
        }
        const result = await record('create', '만듦', parts, args.name, args.text)
        const report = await savedLesson(result, args.name, args.text, inspectLesson, true)
        return addExtension
          ? `${report} 파일 이름에 .html을 붙여 ${args.name}으로 저장했습니다.`
          : report
      }
      case 'school_mkdir':
        return record('mkdir', '폴더 만듦', parts, args.name)
      case 'school_slides':
      case 'school_quiz':
      case 'school_hwpx':
      case 'school_replace':
      case 'school_delete': {
        let hwpx
        if (tool === 'school_hwpx') {
          if (!teacher && args.replace === true) {
            throw new Error('원본을 보관하도록 다른 이름의 새 한글 문서로 만들어 주세요.')
          }
          standards?.check(args)
          hwpx = await drafts.check(args, sources.get(signal) ?? '', signal, (original) =>
            run('hwpxSource', parts, original)
          )
          args = { ...args, blocks: hwpx.blocks, font: hwpx.font }
        }
        if (tool === 'school_hwpx' && args.replace !== true) {
          const result = await record(
            'hwpx',
            '만듦',
            parts,
            args.name,
            args.blocks,
            false,
            args.worksheet,
            args.font
          )
          filesChanged()
          return { result, name: args.name, folders: parts, tell: hwpx.tell }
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
          tickets.require(ticket)
          requireKey()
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
          args.text = await pictures.embed(row, args.text, requestSignal ?? signal)
        }
        const change =
          tool === 'school_hwpx'
            ? await run('hwpx', parts, args.name, args.blocks, true, args.worksheet, args.font)
            : await run(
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
        if (!(await permitted(request))) {
          return declined
        }
        const result = await record('apply', change.action === 'replace' ? '고침' : '지움', change)
        if (lesson) {
          return lesson
        }
        return tool === 'school_replace'
          ? savedLesson(result, change.name, change.after, inspectLesson, false)
          : tool === 'school_hwpx'
            ? [`${result}${change.tables}`, hwpx.tell].filter(Boolean).join('\n')
            : result
      }
      default:
        throw new Error('지원하지 않는 작업입니다. 사용 가능한 도구를 확인해 주세요.')
    }
  }
  return {
    shop,
    pictures,
    catalog,
    mailLimit,
    sources,
    delegations,
    activity,
    tickets,
    binding,
    nativeWorkspace: teacher ? undefined : nativeWorkspace,
    sortingProfile,
    keeper,
    sorting,
    standards,
    rootOf,
    candidate,
    attach,
    remove,
    operate,
    verifyCitations,
    turn,
    idle(signal, id) {
      const current = turns.get(signal)
      if (!current || current.id !== id) {
        return false
      }
      current.release()
      return true
    },
    hwpxState,
    undo
  }
}
