import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { read, save } from './folder.mjs'
import { creditNumber } from './credit-meter.mjs'
import { mediaSpec, inlinePicture, pictureLabel } from './model-menu.mjs'
import { isNativeHome } from './native-home.mjs'
import { roomMember } from './workroom.mjs'

const cancelled = '그림을 만들지 않았습니다. 선생님이 새로 부탁하기 전에는 다시 요청하지 마세요.'
const waiting =
  '전북AI에서 그림을 준비하고 있습니다. 다시 만들지 말고 아래쪽 그림 기록에서 확인해 주세요.'
const unavailable = '전북AI가 그림을 돌려주지 않았습니다. 사용 내역을 먼저 확인해 주세요.'
function reason(error) {
  if (error.name === 'TimeoutError') {
    return '응답 시간이 지났습니다. 다시 만들지 않았습니다. 전북AI 사용 내역을 확인해 주세요.'
  }
  return (
    {
      400: '그림의 내용이나 크기를 확인해 주세요. 전북AI가 요청을 받지 않았습니다.',
      401: '키를 다시 넣어 주세요.',
      402: '남은 크레딧이 부족합니다.',
      403: '전북AI에서 이 그림이나 모델의 사용을 허용하지 않았습니다.',
      404: '전북AI에서 이 모델이나 그림을 찾지 못했습니다.',
      429: '사용 한도에 닿았습니다. 잠시 뒤 사용 내역을 확인해 주세요.'
    }[error.status] ?? unavailable
  )
}

function operationPath(operation, model) {
  if (
    typeof operation !== 'string' ||
    operation.length > 1024 ||
    !operation.split('/').every((part) => /^[\w.:-]+$/.test(part) && !/^\.+$/.test(part))
  ) {
    throw new Error(unavailable)
  }
  return `images/generate/${operation}/?model=${encodeURIComponent(model)}`
}

function pictureText(args) {
  if (
    Object.keys(args).length !== 1 ||
    typeof args.prompt !== 'string' ||
    !args.prompt.trim() ||
    args.prompt.length > 2000 ||
    /data:|https?:|file:|[\\]/i.test(args.prompt)
  ) {
    throw new Error('사진이나 주소 없이 그림에 넣을 내용을 글로만 적어 주세요.')
  }
  return args.prompt.trim().replace(/\p{Cc}/gu, ' ')
}

export function createPictureStudio({
  teacher = true,
  profile,
  appProfile = profile,
  folders,
  binding,
  session,
  models,
  call,
  normalize,
  balance,
  meter,
  publish,
  mask = (text) => text,
  pollMs = 10000
}) {
  const file = join(profile, 'school-pictures.json')
  let { records = [], job } = read(file) ?? {}
  let pending
  let busy = false
  let message = ''
  let owner
  let showing
  function persist() {
    save(file, { records, job })
  }
  function folderFor(id, destination) {
    if (destination) {
      if (teacher || !destination.root) {
        throw new Error('그림을 만들었던 작업 폴더를 다시 열어 주세요.')
      }
      return { id, root: destination.root, name: destination.name }
    }
    const row = binding(id)
    if (row.role !== 'folder') {
      throw new Error('그림은 폴더봇에게 부탁해 주세요.')
    }
    return row
  }
  function snapshot() {
    return {
      pending: pending?.info,
      busy,
      message,
      paused: !!job && !busy,
      showing,
      records: records.flatMap(({ id, rowId, destination, name, at, cost, model }) => {
        try {
          return [
            {
              id,
              folder: folderFor(rowId, destination).name,
              name,
              at,
              cost,
              model: pictureLabel(model)
            }
          ]
        } catch {
          return []
        }
      })
    }
  }
  function announce() {
    publish(snapshot())
  }
  function connect() {
    const signal = session()
    if (owner !== signal) {
      owner = signal
      signal.addEventListener(
        'abort',
        () => {
          pending?.answer(false)
          if (job) {
            job = undefined
            try {
              persist()
            } catch {
              console.warn('이전 그림의 진행 기록을 정리하지 못했습니다.')
            }
          }
          showing = undefined
          message = ''
          if (!busy) {
            announce()
          }
        },
        { once: true }
      )
    }
    return signal
  }
  async function authorize(info, signal) {
    signal.throwIfAborted()
    return new Promise((resolve) => {
      const cancel = () => answer(false)
      const timer = setTimeout(cancel, 180000)
      function answer(yes) {
        if (pending?.info !== info) {
          return
        }
        pending = undefined
        signal.removeEventListener('abort', cancel)
        clearTimeout(timer)
        resolve(!!yes && info.canCreate && !signal.aborted)
        announce()
      }
      signal.addEventListener('abort', cancel, { once: true })
      pending = { info, answer }
      announce()
    })
  }
  async function finish(data, task, signal) {
    signal.throwIfAborted()
    if (data?.status === 'failed' || data?.status === 'cancelled') {
      job = undefined
      persist()
      throw new Error(unavailable)
    }
    if (data?.model && data.model !== task.model) {
      throw new Error(unavailable)
    }
    if (data?.data?.length !== 1 || typeof data.data[0]?.url !== 'string') {
      throw new Error(unavailable)
    }
    const bytes = normalize(data.data[0].url)
    const row = folderFor(task.rowId, task.destination)
    const previous = task.sessionId
      ? records.filter((item) => item.sessionId === task.sessionId).map((item) => item.name)
      : []
    const stored = await folders.run(row.root, 'writePicture', [bytes, previous], signal)
    const record = {
      ...stored,
      id: task.id,
      rowId: row.id,
      sessionId: task.sessionId,
      destination: task.destination,
      model: task.model,
      cost: task.cost,
      at: Date.now()
    }
    job = undefined
    records = [record, ...records].slice(0, 100)
    persist()
    signal.throwIfAborted()
    showing = record.id
    message = '그림을 저장했습니다.'
    return {
      name: record.name,
      folder: row.name,
      credits: record.cost,
      lesson: `수업용 HTML에서 <img src="그림:${record.name}" alt="그림 설명"> 형식으로 한 번 넣을 수 있습니다.`
    }
  }
  async function poll(task, signal) {
    const path = operationPath(task.operation, task.model)
    for (let i = 0; i < 30; i++) {
      await delay(pollMs, undefined, { signal })
      folderFor(task.rowId, task.destination)
      const data = await call(path, undefined, signal)
      if (data.status !== 'processing' && data.status !== 'pending') {
        return finish(data, task, signal)
      }
    }
    throw new DOMException('Timeout', 'TimeoutError')
  }
  async function resume(signal) {
    if (!job || busy) {
      return
    }
    busy = true
    message = waiting
    announce()
    try {
      await poll(job, signal)
    } catch (e) {
      message = signal.aborted ? '' : reason(e)
    } finally {
      busy = false
      announce()
    }
  }
  async function request(row, args, stop, round, selected, sessionId) {
    let destination
    if (!teacher && row.role === 'orca') {
      const name = isNativeHome(appProfile, row.root) ? `‘${row.name}’ 봇` : basename(row.root)
      destination = { root: row.root, name }
    }
    const prompt = await mask(pictureText(args))
    if (!prompt || typeof prompt !== 'string') {
      throw new Error('그림 설명을 확인해 주세요.')
    }
    if (busy || job) {
      throw new Error('앞서 부탁한 그림의 결과를 그림 기록에서 먼저 확인해 주세요.')
    }
    const account = connect()
    const signal = AbortSignal.any([account, stop])
    busy = true
    showing = undefined
    message = '그림 값을 확인하고 있습니다.'
    let reading
    let sent = false
    try {
      await folders.run(folderFor(row.id, destination).root, 'verifyPicture', [], signal)
      const model = await models.chosen('image', selected)
      if (!inlinePicture(model.id)) {
        message =
          '외부에서 받아야 하는 그림입니다. 그림 목록에서 전북AI가 바로 주는 모델을 골라 주세요.'
        return message
      }
      const { body, size } = mediaSpec('image', model.id)
      const price = await models.quote('image', model.id, signal).catch(() => undefined)
      const state = await balance()
      const remaining = state.status === 'ready' ? state.remaining : undefined
      const canCreate = price !== undefined && remaining !== undefined && remaining >= price.credits
      message = ''
      if (
        !(await authorize(
          {
            id: randomUUID(),
            folder: destination?.name ?? row.name,
            direct: !!sessionId,
            model: model.label,
            prompt,
            size,
            price,
            remaining,
            canCreate
          },
          signal
        ))
      ) {
        message = cancelled
        return cancelled
      }
      message = '값과 남은 크레딧을 다시 확인하고 있습니다.'
      announce()
      const latest = await models.quote('image', model.id, signal)
      const available = await balance()
      if (!latest || latest.credits !== price.credits || latest.bound !== price.bound) {
        const updated = latest ? `${latest.credits} 크레딧` : '값을 모름'
        message = `그림 값이 달라져 만들지 않았습니다. 앞서 ${price.credits} 크레딧, 지금 ${updated}입니다.`
        return message
      }
      if (available.status !== 'ready' || available.remaining < price.credits) {
        message = '남은 크레딧을 확인하지 못했거나 부족해 만들지 않았습니다.'
        return message
      }
      signal.throwIfAborted()
      folderFor(row.id, destination)
      message = '그림 한 장을 만들고 있습니다.'
      announce()
      reading = meter.start(row, model.id, round)
      sent = true
      const data = await call('images/generate/', { ...body, prompt }, signal)
      signal.throwIfAborted()
      const cost =
        creditNumber(data?.billing?.deducted_credit) ?? creditNumber(data?.credits_charged)
      reading.finish(cost)
      const task = {
        id: randomUUID(),
        rowId: row.id,
        model: model.id,
        cost,
        sessionId,
        destination
      }
      if (data?.status === 'processing') {
        operationPath(data.operation_id, task.model)
        job = { ...task, operation: data.operation_id }
        persist()
        message = waiting
        announce()
        return await poll(job, account)
      }
      return await finish(data, task, account)
    } catch (e) {
      message = account.aborted
        ? ''
        : sent
          ? reason(e)
          : '모델이나 잔액을 확인하지 못해 그림을 만들지 않았습니다.'
      return message || cancelled
    } finally {
      reading?.finish()
      busy = false
      announce()
    }
  }
  async function control(input) {
    const signal = connect()
    if (input.action === 'list') {
      if (job && !busy && !message) {
        void resume(signal)
      }
      return snapshot()
    }
    if (input.action === 'resume') {
      void resume(signal)
      return snapshot()
    }
    if (input.action === 'answer') {
      if (pending && pending.info.id === input.id) {
        pending.answer(input.allow === true)
      }
      return snapshot()
    }
    if (input.action === 'inline' && typeof input.sessionId === 'string' && input.sessionId) {
      const item = records.find(
        (record) => record.sessionId === input.sessionId && record.name === input.name
      )
      if (!item) {
        return snapshot()
      }
      const root = item.destination?.root ?? folderFor(item.rowId).root
      if (teacher && item.destination && !isNativeHome(appProfile, root) && !roomMember(root)) {
        return snapshot()
      }
      const image = await folders.run(root, 'inlinePicture', [item], signal)
      return { ...snapshot(), image, showing: item.id }
    }
    if (!['preview', 'undo'].includes(input.action)) {
      throw new Error('그림을 다시 골라 주세요.')
    }
    const entry = records.find((item) => item.id === input.id)
    if (!entry) {
      throw new Error('그림 기록을 다시 확인해 주세요.')
    }
    const row = folderFor(entry.rowId, entry.destination)
    const undo = input.action === 'undo'
    const image = await folders.run(row.root, 'usePicture', [entry, undo], signal)
    if (undo) {
      records = records.filter((item) => item.id !== entry.id)
      if (showing === entry.id) {
        showing = undefined
      }
      persist()
      message = '만든 그림 파일을 지웠습니다. 쓴 크레딧은 돌아오지 않습니다.'
      announce()
    }
    return { ...snapshot(), image }
  }
  async function embed(row, html, signal) {
    if (typeof html !== 'string') {
      return html
    }
    if (/data-school-picture\s*=/i.test(html)) {
      throw new Error('그림 기록에서 받은 파일 이름만 사용해 주세요.')
    }
    if (!html.includes('그림:수업 그림 ')) {
      return html
    }
    const tags = [...html.matchAll(/<img\b[^>]*?\bsrc="그림:(수업 그림 [^"]{1,40}\.png)"[^>]*>/gi)]
    if (tags.length !== 1) {
      throw new Error('그림 기록에서 만든 그림 한 장의 이름을 확인해 주세요.')
    }
    const name = tags[0][1]
    const item = records.find((entry) => entry.name === name && entry.rowId === row.id)
    if (!item) {
      throw new Error('이 폴더에서 만든 그림의 이름을 확인해 주세요.')
    }
    const data = await folders.run(row.root, 'usePicture', [item, false], signal)
    const url = normalize(data, true)
    return html.replace(tags[0][0], () =>
      tags[0][0].replace(`src="그림:${name}"`, `data-school-picture="${name}" src="${url}"`)
    )
  }
  return { request, control, embed }
}
