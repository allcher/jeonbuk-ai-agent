import { join } from 'node:path'
import { formAnswer } from './form-evidence.mjs'
import { read, save } from './folder.mjs'

export function createDelegations(
  activity,
  profile,
  waitMs = 300_000,
  onLateReply = () => {},
  checkForms
) {
  const path = profile && join(profile, 'school-delegations.json')
  const waiting = new Map()
  const workers = new Map()
  let items = (path && read(path)) ?? []
  let group
  let closing = false
  function persist() {
    if (path && !closing) {
      save(
        path,
        items.map((item) => {
          if (item.late && item.state !== 'stopped') {
            return { ...item, notice: undefined }
          }
          return item
        })
      )
    }
  }
  for (const item of items) {
    if (item.state === 'working') {
      item.state = 'stopped'
      item.notice = '앱이 꺼져서 멈췄어요. 다시 부탁해 주세요.'
    }
  }
  if (items.length) {
    persist()
  }
  function waitForReply(id, owner, target, turn, signal, sources = []) {
    if (items.some((item) => item.id === id)) {
      throw new Error('이미 받은 부탁입니다.')
    }
    if (group !== turn || !group) {
      group = turn
      items = items.filter((item) => item.state === 'working' || item.pending)
    }
    const item = { id, folder: target.id, name: target.name, state: 'working' }
    items.push(item)
    persist()
    return new Promise((resolve) => {
      const cancel = () => finish('stopped', '답 없이 끝났어요. 다시 부탁해 주세요.')
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel)
        item.late = true
        resolve({
          bot: target.name,
          state: 'working',
          message: `${target.name}봇이 아직 만들고 있어요. 끝나면 알려 드릴게요.`
        })
      }, waitMs)
      timer.unref()
      function finish(state, message, confirmed = []) {
        if (!waiting.delete(id)) {
          return
        }
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        item.state = state
        if (state === 'stopped' && task.files.size) {
          message =
            '파일은 저장됐지만 담당 봇의 답장은 오지 않았어요. 저장된 파일을 먼저 확인해 주세요.'
        }
        // Keep document text out of the persisted stop notice.
        if (state === 'stopped') {
          item.notice = message
        }
        // Keep the save tool's disclosure even when the worker only replies with a filename.
        const files = [...task.files]
        const changes = files.flatMap((file) => task.turn?.documentChanges?.get(file) ?? [])
        const evidence = task.turn?.formEvidence
        if (evidence?.size && turn && confirmed.length) {
          turn.formEvidence ??= new Map()
          for (const [file, lines] of evidence) {
            turn.formEvidence.set(`${target.name} / ${file}`, lines)
            changes.push(...lines)
          }
          message = formAnswer(message, evidence)
        }
        const missing = changes.filter((line) => !message.includes(line))
        if (missing.length) {
          message = [message, ...missing].join('\n')
        }
        if (confirmed.length) {
          message = [message, ...confirmed].join('\n')
        }
        if (item.late) {
          item.pending = true
          if (state !== 'stopped') {
            item.notice = message
          }
        }
        resolve({
          bot: target.name,
          state,
          message,
          ...(confirmed.length ? { confirmed } : {}),
          file: item.file,
          files,
          ...(changes.length ? { tell: changes.join('\n') } : {})
        })
        persist()
        if (item.late && !closing) {
          onLateReply()
        }
      }
      const task = {
        item,
        sources,
        finish,
        target: target.botId,
        owner: owner.botId,
        files: new Set()
      }
      waiting.set(id, task)
      for (const [active, worker] of workers) {
        if (worker.bot === task.target && worker.ids.has(id)) {
          task.turn = active
        }
      }
      signal.addEventListener('abort', cancel, { once: true })
      if (signal.aborted) {
        cancel()
      }
    })
  }
  async function reply(id, from, message) {
    const task = waiting.get(id)
    if (!task || task.target !== from.botId) {
      throw new Error('이미 답했거나 끝난 요청입니다. 새 답을 보내지 마세요.')
    }
    const confirmed = await checkForms?.(from, task.turn)
    if (waiting.get(id) !== task) {
      throw new Error('이미 답했거나 끝난 요청입니다. 새 답을 보내지 마세요.')
    }
    const failed = /^(?:실패|처리 불가|오류)[:： ]/.test(message)
    activity.record(from.name, failed ? '실패' : '답', '만능봇')
    task.finish(failed ? 'failed' : 'done', message, confirmed)
    return { received: true }
  }
  function saved(row, parts, file, turn) {
    if (!turn || !file) {
      return
    }
    for (const task of waiting.values()) {
      if (task.target !== row.botId || task.turn !== turn) {
        continue
      }
      task.files.add([...parts, file].join(' / '))
      if (/\.html$/i.test(file)) {
        task.item.file = file
        task.item.parts = parts
      }
    }
  }
  function started(row, turn, text, last) {
    const content = last?.role === 'user' ? last.content : ''
    turn.request = Array.isArray(content)
      ? content
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n')
      : (content ?? '')
    const ids = new Set(text.match(/msg_[0-9a-f]{12}/g) ?? [])
    workers.set(turn, { bot: row.botId, ids })
    const assigned = []
    for (const task of waiting.values()) {
      if (!task.turn && task.target === row.botId && ids.has(task.item.id)) {
        task.turn = turn
        assigned.push(task.item.id)
      }
    }
    return assigned
  }
  function ended(turn) {
    workers.delete(turn)
    for (const task of waiting.values()) {
      if (task.turn === turn) {
        task.finish('stopped', '답 없이 끝났어요. 다시 부탁해 주세요.')
      }
    }
  }
  function stop(botId) {
    for (const task of waiting.values()) {
      if (task.target === botId || task.owner === botId) {
        task.finish('stopped', '답 없이 끝났어요. 다시 부탁해 주세요.')
      }
    }
  }
  function notifications() {
    const notices = []
    for (const item of items) {
      if (item.pending) {
        delete item.pending
        notices.push(item.id)
      }
    }
    if (notices.length) {
      persist()
    }
    return notices
  }
  return {
    waitForReply,
    sources(row, turn) {
      return [...waiting.values()].flatMap((task) =>
        turn && task.turn === turn && task.target === row.botId ? task.sources : []
      )
    },
    reply,
    saved,
    started,
    ended,
    stop,
    notifications,
    close: () => {
      closing = true
    },
    has: (id) => waiting.has(id),
    items: () => items
  }
}
