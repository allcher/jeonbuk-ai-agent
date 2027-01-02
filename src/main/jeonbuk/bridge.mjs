import { addReplies, folderRole, withReplies, teamContext } from './team.mjs'
import { classroomGuide, lessonEffort, schoolGuide } from './guide.mjs'
import { markTeacherPrefix, teacherTools } from './teacher-tools.mjs'
import { createServer } from 'node:http'
import { appendFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, linkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { once } from 'node:events'
import { relayMessage, withoutThinking } from './message-stream.mjs'
import { rememberCalls } from './gemini-calls.mjs'
import { readChat, chatRequest, answerChat, answerMedia } from './chat-wire.mjs'
import { mailModels, modelGuide } from './mail-models.mjs'
import { providerOf } from './model-catalog.mjs'
import { FolderFiles } from './folder.mjs'
import { openWorkspaceService } from './workspace-service.mjs'
import { createWorkspaces } from './workspaces.mjs'
import { connectStandards } from './standards/selection.mjs'
import { createDesk } from './desk.mjs'
import { connectSorting } from './intake.mjs'
import { locations, explain } from './locations.mjs'
import { engineEnvironment, engineTools, allowed, shopTools } from './environment.mjs'
import { commandScope } from './command-scope.mjs'
import { deletionPrompt, schoolCommandCopy } from './command-copy.mjs'
import { reviewOperation } from './command-review.mjs'
import { planCommandBackup } from './command-backup.mjs'
import { scriptRuntime } from './script-runtime.mjs'
import { roomLabel, schoolWorkroom } from './workroom-root.mjs'
import { restoreRoomBots, syncRoomBots } from './workroom-profiles.mjs'

import { assignedFolders, secretary } from './activity.mjs'

function teacherSystem(body, row, chat, initial) {
  const assistant = row.role === 'assistant'
  const guide = assistant ? secretary() : classroomGuide
  const detail = assistant ? initial : folderRole(row)
  const engine = assistant ? undefined : body.system
  if (chat) {
    return [schoolGuide, guide, engine, detail].filter(Boolean).join('\n')
  }
  const text = (value) => ({ type: 'text', text: value })
  const context = Array.isArray(engine) ? engine : engine ? [text(engine)] : []
  return [text(schoolGuide), text(guide), ...context, text(detail)]
}

function selfCheck(profile) {
  const dir = mkdtempSync(join(profile, 'check-'))
  try {
    const state = join(dir, 'private')
    mkdirSync(state)
    const root = join(dir, 'school')
    mkdirSync(root)
    const folder = new FolderFiles(state, root, { homes: [], known: [], reserved: [] })
    folder.create([], '안.txt', '안')
    const outside = join(dir, 'out.txt')
    writeFileSync(outside, '밖')
    linkSync(outside, join(root, '링크.txt'))
    if (folder.read([], '안.txt') !== '안') {
      throw new Error('check')
    }
    for (const filename of ['링크.txt', '../out.txt', outside]) {
      try {
        folder.read([], filename)
      } catch {
        continue
      }
      throw new Error('check')
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
export async function startBridge({
  teacher = true,
  roomFolders = /** @type {{id: string, folderPath: string}[]} */ ([]),
  chooseRoom = /** @type {(problem: {from:string, blocked:boolean, issue:string})=>Promise<{action:'pick',path:string}|{action:'new'|'close'}>} */ (
    async () => ({ action: 'close' })
  ),
  connections = /** @type {import('./tools/hub').ToolHub | undefined} */ (undefined),
  openShop,
  profile,
  desktop,
  repo,
  home,
  models,
  requireKey,
  forward,
  meter,
  filesChanged,
  botService,
  nativeWorkspace,
  media,
  approve,
  inspectLesson = async (_html, _quiz = false) => '',
  lookup,
  renameRoomBot = /** @type {((id: string, name: string) => Promise<unknown>) | undefined} */ (
    undefined
  ),
  sessionBot,
  places = locations(undefined, [repo, home])
}) {
  if (teacher) {
    selfCheck(profile)
  }
  let shop
  try {
    shop = await openShop?.()
  } catch {
    console.warn('장바구니 보호 검사가 실패해 쇼핑 도구를 껐습니다.')
  }
  const available = !teacher
    ? ['school_hwpx', 'school_read', 'school_inbox', 'school_move']
    : shop
      ? [...allowed, ...shopTools]
      : allowed
  const launch = teacher && schoolWorkroom()
  const folders = openWorkspaceService(repo, profile, places, {
    nativeMode: teacher === false,
    filesChanged: teacher ? filesChanged : undefined
  })
  let roomNotice
  let records = profile
  if (launch) {
    try {
      let choice = await folders.run(launch, 'resumeWorkroom', [roomFolders])
      while (choice.recovery) {
        const answer = await chooseRoom({
          ...choice.recovery,
          from: roomLabel(choice.recovery.from, places.known)
        })
        if (answer.action === 'close' || (choice.recovery.blocked && answer.action !== 'new')) {
          throw new Error(`${choice.recovery.issue} 작업실을 연결하지 않았습니다.`)
        }
        choice = await folders.run(launch, 'resumeWorkroom', [roomFolders, answer])
      }
      if (!choice.root) {
        throw new Error('작업실을 연결하지 않았습니다. 앞 작업실을 확인하고 다시 켜 주세요.')
      }
      process.env.JBAI_WORKROOM = choice.root
      records = choice.records
      roomNotice = choice.notice && {
        ...choice.notice,
        path: roomLabel(choice.notice.path, places.known)
      }
      if (renameRoomBot) {
        await syncRoomBots(profile, lookup, renameRoomBot)
      }
    } catch (error) {
      await folders.close()
      shop?.close()
      throw error
    }
  }
  const rooms = createWorkspaces({
    hwpxRepo: repo,
    teacher,
    nativeWorkspace,
    profile: records,
    appProfile: profile,
    folders,
    botService,
    filesChanged,
    media,
    sessionBot,
    lookup,
    approve,
    requireKey,
    shop,
    inspectLesson
  })
  await restoreRoomBots(profile, rooms, folders, launch && botService, lookup)
  const desk = createDesk(rooms, folders, lookup, desktop, roomNotice)
  connectSorting(desk, rooms)
  connectStandards(desk, rooms)
  const { tickets, catalog } = rooms
  // The engine's own tools write past our file service; its next request means they finished.
  const engineWrote = new WeakSet()
  function engineFinished(session) {
    if (engineWrote.delete(session)) {
      filesChanged?.()
    }
  }
  // What earlier requests of a conversation carried, so later ones repeat it exactly.
  const memories = new WeakMap()
  function remembered(session) {
    if (!memories.has(session)) {
      memories.set(session, { replyIds: new Set(), refused: new Set() })
    }
    return memories.get(session)
  }
  const workroom = schoolWorkroom()
  function scopeOf({ workspace, row }) {
    let registered
    if (teacher) {
      registered = row.role === 'assistant' ? catalog.data.intake : row.root
    } else if (workspace && nativeWorkspace) {
      try {
        registered = nativeWorkspace(workspace)
      } catch {
        // Unregistered directories require confirmation.
      }
    }
    return commandScope({
      profile,
      home,
      repo,
      program: dirname(process.execPath),
      teacher,
      workroom,
      registered,
      folder: lookup(row.botId)?.folder,
      workspace
    })
  }
  const stopMessage =
    '허락하지 않아 작업을 멈췄습니다. 다른 방법으로 시도하지 말고 멈춘 까닭을 알려 주세요.'
  async function checkCommand(ticket, body, signal) {
    const lease = tickets.require(ticket)
    const permission = tickets.commands(ticket)
    if (!permission || permission.refused) {
      return stopMessage
    }
    const turn = AbortSignal.any([signal, permission.signal])
    const scope = scopeOf(lease)
    let workdir
    if (teacher && body.tool === 'bash' && !body.args.workdir) {
      workdir = rooms.rootOf(lease.row)
      body.args.workdir = workdir
    }
    const runtime =
      body.tool === 'bash' ? await scriptRuntime(body.args?.command, scope, repo) : undefined
    const review = await reviewOperation(
      body,
      scope,
      !!runtime?.env,
      permission,
      catalog.data.askChanges
    )
    if (runtime?.unavailable && review.decision === 'allow') {
      review.decision = 'ask'
      Object.assign(
        review,
        schoolCommandCopy(body, scope, {
          action: '명령 실행',
          reason: '설치된 프로그램의 작업 범위를 제한할 수 없습니다'
        })
      )
    }
    if (turn.aborted || permission.refused) {
      return stopMessage
    }
    if (review.decision === 'deny') {
      permission.refuse(review.title)
      return `${review.title} 다른 방법으로 시도하지 말고 멈춘 까닭을 알려 주세요.`
    }
    let plan
    let { title, detail } = review
    const { keeper } = rooms
    const overwrite = body.tool === 'bash' && !review.deletion ? review.overwrite : undefined
    if (overwrite) {
      let wanted
      try {
        wanted = await keeper.plan(overwrite, scope, turn)
      } catch {
        wanted = { refusal: '덮어쓰기 전에 원본을 확인할 수 없어 멈췄습니다.' }
      }
      if (turn.aborted) {
        return stopMessage
      }
      if (wanted.refusal) {
        permission.refuse(wanted.refusal)
        return `${wanted.refusal} 다른 방법으로 시도하지 말고 멈춘 까닭을 알려 주세요.`
      }
      ;({ plan } = wanted)
      if (wanted.note) {
        title = title.replace('허락할까요?', `${wanted.note} 허락할까요?`)
      }
    }
    if (review.deletion) {
      try {
        plan = await planCommandBackup(body, scope, folders, turn)
      } catch {
        permission.refuse('지우기 전에 원본을 확인할 수 없어 멈췄습니다.')
        return '지우기 전에 원본을 확인할 수 없어 멈췄습니다.'
      }
      ;({ title, detail } = deletionPrompt(body, scope, review, plan))
    }
    if (
      review.decision === 'ask' &&
      !(await permission.ask(body.callID, title, turn, review.outside, detail, review.shell))
    ) {
      return stopMessage
    }
    tickets.require(ticket)
    const key = `${lease.sessionId} ${body.callID}`
    let keeps = false
    if (overwrite && plan && !turn.aborted && !permission.refused) {
      try {
        keeps = await keeper.keep(key, plan, permission.signal, turn)
      } catch (error) {
        if (turn.aborted) {
          return stopMessage
        }
        const why = `${error.message} 덮어쓰기는 하지 않았습니다.`
        permission.refuse(why)
        return `${why} 다른 방법으로 시도하지 말고 멈춘 까닭을 알려 주세요.`
      }
    } else if (plan && !plan.warning && !turn.aborted && !permission.refused) {
      try {
        await folders.run(plan.root, 'commandStore', [plan], turn)
        filesChanged()
      } catch {
        permission.refuse(
          '원본 보관을 마치지 못해 지우기를 멈췄습니다. 파일과 저장 공간을 확인해 주세요.'
        )
        return '원본 보관을 마치지 못해 지우기를 멈췄습니다. 파일과 저장 공간을 확인해 주세요.'
      }
    }
    if (turn.aborted || permission.refused) {
      await keeper.finished(key)
      return stopMessage
    }
    permission.reviewed(body.callID, scope.inspect, review.decision === 'ask', workroom)
    return { runtime: review.decision === 'allow' ? runtime : undefined, keeps, workdir }
  }
  const currentModels = () => {
    const entries = media?.models?.known?.() ?? []
    return entries.some((item) => item.kind === 'llm') ? entries : [...models, ...entries]
  }
  const audit = (tool, result, reason = '') =>
    appendFileSync(
      join(profile, 'school-events.jsonl'),
      `${JSON.stringify({ at: new Date().toISOString(), tool, result, reason })}\n`
    )
  const server = createServer(async (req, res) => {
    try {
      if (
        (req.method !== 'POST' && req.url !== '/mcp') ||
        req.headers.origin ||
        req.headers.host !== `${server.address().address}:${server.address().port}`
      ) {
        throw new Error('request')
      }
      if (teacher && req.url === '/mcp' && connections) {
        return await connections.serve(req, res, tickets)
      }
      const idle = req.url === '/idle'
      const check = req.url === '/check'
      const done = req.url === '/done'
      const tools = req.url === '/tool' || idle || check || done
      const chat = /^\/(?:v1\/)?chat\/completions\/?(?:\?.*)?$/.test(req.url)
      if (
        (!teacher && (idle || (req.url === '/tool' && !nativeWorkspace))) ||
        (!tools && !chat && !/^\/v1\/messages(?:\?.*)?$/.test(req.url))
      ) {
        throw new Error('request')
      }
      const ticket = chat
        ? /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? '')?.[1]
        : req.headers[tools ? 'x-jbai' : 'x-api-key']
      const disconnected = new AbortController()
      res.once('close', () => disconnected.abort())
      const signal = AbortSignal.any([tickets.require(ticket).signal, disconnected.signal])
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4 * 1024 * 1024) {
          throw new Error('large')
        }
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const wire = JSON.parse(bytes.toString())
      const body = chat ? readChat(wire) : wire
      requireKey()
      tickets.require(ticket)
      if (check) {
        const result = await checkCommand(ticket, body, signal)
        if (typeof result === 'string') {
          res.writeHead(403).end(JSON.stringify({ error: result }))
        } else {
          if (teacher && ['bash', 'edit', 'write', 'apply_patch'].includes(body.tool)) {
            engineWrote.add(tickets.require(ticket).signal)
          }
          res.end(JSON.stringify(result))
        }
        return
      }
      if (done) {
        await rooms.keeper.finished(`${tickets.require(ticket).sessionId} ${body.callID}`)
        res.end('{}')
        return
      }
      if (idle) {
        const { signal: session } = tickets.require(ticket)
        engineFinished(session)
        if (rooms.idle(session, body.turn)) {
          tickets.mark(ticket, undefined)
        }
        res.end('{}')
        return
      }
      if (tools) {
        const name = available.includes(body.tool) ? body.tool : 'unknown'
        if (name === 'unknown') {
          throw new Error('tool')
        }
        try {
          const result = await rooms.operate(
            ticket,
            name,
            body.args ?? {},
            () => !res.destroyed,
            signal
          )
          tickets.require(ticket)
          audit(name, 'ok')
          res.end(JSON.stringify(result))
        } catch (error) {
          const input = body.args?.name
          const reason =
            typeof input !== 'string' ? 'policy' : /[\\/]/.test(input) ? 'path' : 'file'
          audit(name, 'denied', reason)
          res.writeHead(403).end(JSON.stringify({ error: explain(error) }))
        }
        return
      }
      const lease = tickets.require(ticket)
      const selected = currentModels().find((item) => item.id === body.model)
      if (
        !selected ||
        selected.quoteOnly ||
        (selected.kind && chat !== (providerOf(selected.id) === 'jbai-chat'))
      ) {
        throw new Error('model')
      }
      if (tickets.commands(ticket)?.finishRefusal(res, body.model, !!body.stream, chat)) {
        return
      }
      if (
        teacher &&
        connections?.beforeModel(
          body,
          lease,
          req.headers['x-jbai-turn'],
          res,
          chat ? answerChat : undefined
        )
      ) {
        return
      }
      if (
        teacher &&
        body.tools?.some(
          (t) =>
            (t.type && t.type !== 'custom') ||
            (!engineTools.includes(t.name) &&
              !available.includes(t.name) &&
              !connections?.accepts(lease, t.name))
        )
      ) {
        throw new Error('model')
      }
      // The gateway rejects the SDK's adaptive thinking block_binding extension.
      if (body.thinking?.type === 'adaptive') {
        delete body.thinking.block_binding
      }
      const { row, signal: session } = lease
      engineFinished(session)
      if (!teacher) {
        rooms.rememberMessages(session, body.messages)
      }
      const turn = teacher ? rooms.turn(session, req.headers['x-jbai-turn']) : undefined
      if (chat && ['image', 'video'].includes(selected.kind)) {
        if (turn) {
          tickets.mark(ticket, turn)
        }
        return await answerMedia(res, selected, wire, rooms, media, lease, signal, turn)
      }
      if (turn) {
        tickets.mark(ticket, turn)
        rooms.rememberMessages(session, body.messages)
        if (wire.tools) {
          wire.tools = teacherTools(wire.tools, chat, row.role === 'assistant', workroom)
        }
        const memory = remembered(session)
        if (row.role === 'assistant') {
          turn.requestedAstra ??= tickets.requestedAstra(lease.sessionId, body.messages)
          turn.models ??= mailModels(currentModels())
          const initial = teamContext(
            memory,
            turn,
            wire,
            assignedFolders(catalog),
            modelGuide(turn.models)
          )
          body.system = teacherSystem(body, row, chat, initial)
        } else {
          body.system = teacherSystem(body, row, chat)
          if (!turn.replyIds) {
            turn.replyIds = rooms.delegations.started(
              row,
              turn,
              rooms.sources.get(session),
              body.messages.at(-1)
            )
            turn.replyIds.forEach((id) => memory.replyIds.add(id))
          }
          if (chat) {
            body.system = withReplies(body.system, turn.replyIds)
          } else {
            body.messages = addReplies(body.messages, memory.replyIds)
          }
        }
      }
      const effort = selected.effort ?? lessonEffort(body.model)
      if (teacher && !chat && selected.status === '대화만') {
        delete body.tools
        delete body.tool_choice
      }
      if (teacher && !chat) {
        markTeacherPrefix(body, workroom)
      }
      if (teacher && !chat && effort && !body.output_config?.effort) {
        body.output_config = { ...body.output_config, effort }
      }
      await relayMessage(
        chat
          ? chatRequest(wire, body, selected, teacher, session)
          : (withoutThinking(body, remembered(session).refused) ?? body),
        async (bytes, stop) => {
          tickets.require(ticket)
          const response = await forward(bytes, stop, chat)
          tickets.require(ticket)
          return response
        },
        res,
        signal,
        undefined,
        () => turn?.changed ?? false,
        rememberCalls(
          session,
          body.model,
          meter?.start(row, body.model, rooms.mailLimit.turn, chat ? selected.rates : undefined)
        ),
        remembered(session).refused,
        teacher,
        turn?.formEvidence
      )
    } catch {
      if (!res.headersSent) {
        res.writeHead(403, { 'Content-Type': 'application/json' })
      }
      if (req.url === '/tool') {
        res.end(
          JSON.stringify({
            error: '대화가 종료되었거나 연결이 끊겼습니다. 목록에서 봇을 다시 열어 주세요.'
          })
        )
        return
      }
      res.end(
        JSON.stringify({
          type: 'error',
          error: { type: 'permission_error', message: '전북AI 연결과 작업 폴더를 확인해 주세요.' }
        })
      )
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  server.unref()
  const address = `http://127.0.0.1:${server.address().port}`
  let closing
  return {
    connections,
    configureNativeFiles(env, cwd) {
      if (teacher || !nativeWorkspace || !cwd) {
        return
      }
      try {
        nativeWorkspace(cwd)
      } catch {
        return
      }
      env.JBAI_NATIVE_FILES = 'on'
    },
    desk,
    rooms,
    tickets,
    get environment() {
      const env = engineEnvironment(home, repo, address, '', currentModels(), !!shop, teacher)
      return { ...env, JBAI_PROFILE: profile }
    },
    close: (timeoutMs) => {
      if (closing) {
        return closing
      }
      server.close()
      shop?.close()
      rooms.delegations.close()
      tickets.close()
      closing = folders.close(timeoutMs)
      return closing
    }
  }
}
