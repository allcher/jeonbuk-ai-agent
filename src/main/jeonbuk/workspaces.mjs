import { checkMailSources } from './mail-sources.mjs'
import { undoCreations } from './folder-undo.mjs'
import { planSorting, finishSorting } from './sort-plan.mjs'
import { folderMaker, publishMap } from './make-folder.mjs'
import { onTeam, settleRecords } from './workroom.mjs'
import { requireSafe } from './folder.mjs'
import { describe } from './team.mjs'
import { join } from 'node:path'
import { sortingRoot } from './arrange.mjs'
import { createSorting } from './intake.mjs'
import { scenes } from './scenes.mjs'
import { commandRoot } from './command-backup.mjs'
import { createCommandKeeper, permitChange } from './command-keeper.mjs'
import { hwpxEditState, runHwpxTurn, undoHwpxEdit, verifyForms } from './hwpx-tools.mjs'
import { schoolWorkroom } from './workroom-root.mjs'
import { createDelegations } from './delegation.mjs'
import { createPictureStudio } from './picture-studio.mjs'
import { randomUUID } from 'node:crypto'
import { createDocumentTools } from './workspace-documents.mjs'
import { Activity } from './activity.mjs'
import { createPost, MailLimit } from './post.mjs'
import { FolderCatalog } from './catalog.mjs'
import { EngineTickets } from './tickets.mjs'
import { createStandards } from './standards/selection.mjs'

const readonly = new Set(['school_list', 'school_search', 'school_read', 'school_inbox'])

export function createWorkspaces({
  hwpxRepo,
  teacher = true,
  nativeWorkspace,
  profile,
  appProfile = profile,
  botService,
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
  const mailLimit = new MailLimit(appProfile)
  const activity = new Activity(profile)
  const catalog = new FolderCatalog(profile)
  if (teacher && schoolWorkroom()) {
    publishMap(catalog, appProfile, lookup)
  }
  const sortingProfile = teacher ? profile : join(profile, 'orca-sorting')
  const pictures = media
    ? createPictureStudio({ ...media, profile, appProfile, folders, binding, teacher })
    : undefined
  const delegations = createDelegations(activity, profile, undefined, filesChanged, (row, turn) =>
    verifyForms(turn, ({ parts, name, filled }) =>
      folders.run(rootOf(row), 'remainingBlanks', [parts, name, filled], membership.signal)
    )
  )
  const post = createPost(catalog, activity, mailLimit, delegations)
  const standards = teacher && scenes.standards ? createStandards(filesChanged) : undefined
  const documents = createDocumentTools(
    { folders, catalog, binding, rootOf },
    { teacher, standards, filesChanged }
  )
  const scans = new WeakMap()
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
    requireSafe(root, '먼저 정리할 파일 폴더를 준비해 주세요.')
    requireSafe(!teacher || onTeam(row), '지금 쓰는 작업실 안의 폴더를 골라 주세요.')
    return root
  }
  async function candidate(path) {
    const root = await folders.verify(path)
    return { root, name: catalog.candidate(root) }
  }
  async function attach(path, botId, introduction, verify, creation) {
    const { root } = await candidate(path)
    const bot = lookup(botId)
    if (!bot || bot.agent !== 'opencode') {
      throw new Error('연결할 폴더봇을 찾지 못했습니다. 다시 추가해 주세요.')
    }
    await folders.run(root, 'adoptOriginals')
    verify?.()
    return catalog.attach(root, bot, introduction, creation)
  }
  const makeFolder = folderMaker(
    { catalog, candidate, attach, remove, tickets },
    folders,
    botService,
    filesChanged
  )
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
          return folder && join(appProfile, 'bots', folder) === savedRoot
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
    const sorted =
      teacher &&
      typeof id === 'string' &&
      id.startsWith('folders:') &&
      !sortingRoot(sortingProfile, id)
        ? undefined
        : await folders.run(
            root,
            'undo',
            [id, teacher ? catalog.data.folders : []],
            membership.signal
          )
    const result = teacher
      ? await undoCreations({ catalog, tickets, remove, bots: botService, delegations }, id, sorted)
      : sorted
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
    function verifyTurn() {
      tickets.require(ticket)
      requireKey()
      requireSafe(
        alive() && !requestSignal?.aborted && turns.get(signal) === current,
        '부탁이 끝나 폴더 만들기를 멈췄습니다.'
      )
    }
    if (tool === 'school_folder') {
      requireSafe(
        teacher &&
          scenes.assistant &&
          scenes.makeFolders &&
          row.role === 'assistant' &&
          current?.id &&
          schoolWorkroom(),
        '만능봇과 대화할 때만 작업 폴더를 만들 수 있습니다.'
      )
      const result = await makeFolder(current, args, verifyTurn)
      if (result.created) {
        changed()
      }
      return result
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
    const stillActive = () => {
      tickets.require(ticket)
      requireKey()
      return alive()
    }
    const permitted = (request, change) =>
      permitChange(
        { teacher, catalog, commands, approve, signal: requestSignal ?? signal },
        request,
        change,
        stillActive
      )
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
      if (
        row.role === 'assistant' &&
        botService &&
        scenes.sortFolders &&
        current?.id &&
        schoolWorkroom() &&
        scenes.assistant
      ) {
        return planSorting({ catalog, turn: current, run, membership })
      }
      return sorting.start(row, requestSignal ?? signal, current)
    }
    if (
      teacher &&
      schoolWorkroom() &&
      tool === 'school_move' &&
      (row.role === 'assistant' || args.choices)
    ) {
      requireSafe(
        row.role === 'assistant' &&
          current?.plan &&
          scenes.sort &&
          scenes.sortFolders &&
          scenes.assistant &&
          botService,
        '만능봇이 먼저 정리할 파일을 확인해 주세요.'
      )
      return finishSorting({
        turn: current,
        choices: args.choices,
        makeFolder,
        verifyTurn,
        run,
        catalog,
        membership,
        activity,
        filesChanged,
        permitted,
        declined
      })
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
        '만능봇은 정리할 파일을 읽고 넘길 수 있습니다. 다른 작업은 해당 폴더봇에게 부탁해 주세요.'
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
      case 'school_hwpx_edit': {
        if (!teacher || !scenes.edit) {
          throw new Error('이 대화에서는 한글 문서를 고칠 수 없습니다.')
        }
        const shared = Array.isArray(args.fills)
          ? await checkMailSources(
              catalog,
              folders,
              delegations.sources(row, current),
              requestSignal ?? signal
            )
          : []
        const context = { turn: current ?? signal, commands, run, permitted, record, shared }
        return runHwpxTurn(context, {
          repo: hwpxRepo,
          tool,
          root,
          row,
          args,
          parts,
          signal: requestSignal ?? signal
        })
      }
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
        return documents.search(run, parts, args.word)
      case 'school_read':
        return documents.read(lease, args, parts, run)
      case 'school_hwpx':
        return documents.write(lease, args, parts, run, record, permitted, declined, current)
      case 'school_mkdir':
        return record('mkdir', '폴더 만듦', parts, args.name)
      case 'school_create':
      case 'school_slides':
      case 'school_quiz':
      case 'school_replace':
      case 'school_delete':
        return documents.change({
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
          signal: requestSignal ?? signal,
          alive: stillActive
        })
      default:
        throw new Error('지원하지 않는 작업입니다. 사용 가능한 도구를 확인해 주세요.')
    }
  }
  return {
    shop,
    pictures,
    catalog,
    mailLimit,
    mailLaunch: post.launch,
    sources: documents.sources,
    rememberMessages: documents.rememberMessages,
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
    verifyCitations: documents.verifyCitations,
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
