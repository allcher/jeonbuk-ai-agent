import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { savedState } from './edit-state.mjs'
import { rememberEvidence } from './form-evidence.mjs'
import { activeEdits, documentPath } from './folder.mjs'
import { inside } from './locations.mjs'
import { schoolWorkroom } from './workroom-root.mjs'

function checkRoom(root) {
  const room = schoolWorkroom()
  if (room && !inside(room, root)) {
    throw new Error('작업실에 있는 폴더에 문서를 넣어 주세요.')
  }
}

function analyze(repo, data, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(repo, 'src/main/jeonbuk/hwpx-task.mjs'), { workerData: data })
    const fail = () =>
      reject(new Error('문서를 확인하지 못했습니다. 더 작은 폴더나 파일을 골라 주세요.'))
    const stop = () => {
      fail()
      void worker.terminate()
    }
    const timer = setTimeout(stop, 45000)
    signal.addEventListener('abort', stop, { once: true })
    worker.once('error', fail)
    worker.once('message', (message) => {
      for (const key of message.labels ?? []) {
        data.labels.add(key)
      }
      if (message.error) {
        reject(new Error(message.error))
      } else {
        resolve(message)
      }
    })
    worker.once('exit', () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      fail()
    })
  })
}

const attempts = new WeakMap()

export function turnForm(turn, parts, name) {
  turn.forms ??= new Map()
  const key = JSON.stringify([...parts, name])
  if (!turn.forms.has(key)) {
    turn.forms.set(key, { name, parts, labels: new Set(), filled: new Map() })
  }
  return turn.forms.get(key)
}

export async function verifyForms(turn, read) {
  if (!turn) {
    return []
  }
  await attempts.get(turn)?.queue
  const lines = []
  for (const form of turn.forms?.values() ?? []) {
    if (!form.check) {
      continue
    }
    const { name, parts } = form
    const path = [...parts, name].join(' / ')
    const label = `프로그램 확인 · ${path}`
    try {
      const { remaining, count, facts } = await read(form)
      if (form.filled.size) {
        rememberEvidence(turn, path, facts)
      }
      lines.push(
        `${label} · 이번에 채운 칸 ${count}개, 남은 빈칸: ${remaining.join(', ') || '없음'}`
      )
    } catch {
      if (form.filled.size) {
        rememberEvidence(turn, path, [])
      }
      lines.push(`${label} · 파일을 다시 읽지 못해 채운 칸과 남은 빈칸을 확인하지 못했습니다.`)
    }
  }
  return lines
}

// Resolve old-style ordinals against the most recent list shown for this document.
function withLastList(args, parts, last) {
  if (!last || args.tokens !== undefined) {
    return args
  }
  const hits = last.filter(
    (m) =>
      m.name === args.name &&
      m.folders.length === parts.length &&
      m.folders.every((name, i) => name === parts[i]) &&
      !m.readOnly
  )
  if (!hits.length || (args.revision !== undefined && args.revision !== hits[0].revision)) {
    return args
  }
  const position = (n) => (Number.isSafeInteger(n) && n > 0 ? (hits[n - 1]?.occurrence ?? n) : n)
  return {
    ...args,
    revision: hits[0].revision,
    occurrence: position(args.occurrence),
    occurrences: Array.isArray(args.occurrences) ? args.occurrences.map(position) : args.occurrences
  }
}

function refused(state, reason, message) {
  const count = (state.refusals.get(reason) ?? 0) + 1
  state.refusals.set(reason, count)
  if (count >= 2) {
    state.stop = message
  }
}

function remember(state, matches) {
  state.last = matches
  for (const hit of matches ?? []) {
    if (hit.token && !hit.readOnly) {
      state.issued.set(hit.token, hit.token)
    }
  }
}

async function attempt(options, state) {
  const { tool, args, parts, commands } = options
  if (state.stop) {
    commands?.refuse?.(state.stop)
    return {
      status: 'stopped',
      notice: `더 고치지 말고 선생님께 다음 내용을 전하세요. ${state.stop}`
    }
  }
  if (tool === 'school_hwpx_find') {
    const found = await runHwpxTool(options)
    remember(state, found.matches)
    return found
  }
  const file = JSON.stringify([...parts, args.name])
  const numbered = args.occurrence !== undefined || args.occurrences !== undefined
  const input = numbered && state.originals.has(file) ? args : withLastList(args, parts, state.last)
  let result
  try {
    result = await runHwpxTool({ ...options, args: input }, state, file)
  } catch (error) {
    refused(
      state,
      error.message,
      '같은 오류가 두 번 나서 문서 수정을 멈췄습니다. 고칠 글과 위치를 확인해 주세요.'
    )
    throw error
  }
  if (result.status === 'changed') {
    state.last = undefined
    state.refusals.clear()
  } else if (result.status !== 'declined' && result.status !== 'unchanged') {
    const { name, folders, revision } = result
    remember(
      state,
      result.matches?.map((match) => ({ ...match, name, folders, revision }))
    )
    const reason =
      {
        missing: '고칠 글을 찾지 못해',
        stale: '선택한 자리의 글이나 번호표가 달라',
        readOnly: '읽기 전용이라'
      }[result.status] ?? '고칠 글과 선택한 자리가 맞지 않아'
    const target = args.name.replace(/\.hwpx?$/i, '')
    refused(
      state,
      result.notice,
      `‘${target}’ 문서를 두 번 확인했지만 ${reason} 수정을 멈췄습니다.`
    )
  }
  return result
}

export function runHwpxTurn(context, options) {
  const { turn } = context
  let state = attempts.get(turn)
  if (!state) {
    state = {
      refusals: new Map(),
      originals: new Map(),
      issued: new Map(),
      queue: Promise.resolve()
    }
    attempts.set(turn, state)
  }
  const result = state.queue.then(() => attempt({ ...options, ...context }, state))
  state.queue = result.then(
    () => {},
    () => {}
  )
  return result
}

async function runHwpxTool(
  { repo, tool, root, row, args, parts, run, permitted, record, signal, shared, turn },
  state,
  file
) {
  checkRoom(root)
  const verified = await run('verify')
  checkRoom(verified)
  const form =
    args.name && /\.hwpx$/i.test(args.name) ? turnForm(turn, parts, args.name) : undefined
  if (form && args.fills !== undefined) {
    form.check = true
  }
  const { result, change, issued, filled } = await analyze(
    repo,
    {
      tool,
      root: verified,
      shared,
      request: turn.request,
      labels: form?.labels,
      parts,
      args,
      issued: state?.issued,
      original: state?.originals.get(file)
    },
    signal
  )
  signal.throwIfAborted()
  if (!change) {
    return result
  }
  const request = {
    id: change.id,
    name: change.name,
    category: [row.name, ...parts].join(' / '),
    action: 'replace',
    hwpxScope: [
      `고칠 곳 ${result.changedCount}곳 · ${result.changedLocations.join(', ')}`,
      result.unchangedCount
        ? `그대로 둘 곳 ${result.unchangedCount}곳 · ${result.unchangedLocations.join(', ')}${result.unchangedLocations.length < result.unchangedCount ? ' 외' : ''}`
        : ''
    ]
      .filter(Boolean)
      .join('\n'),
    before: result.before,
    after: result.after
  }
  const target = documentPath(verified, parts, change.name)
  const plan = await run('commandPlan', [target])
  if (plan.warning || plan.paths.length !== 1) {
    throw new Error('고치기 전 문서를 보관할 수 없어 원본을 그대로 두었습니다.')
  }
  if (!(await permitted(request, change))) {
    return {
      status: 'declined',
      notice: '허락을 받지 못해 문서를 그대로 두었습니다. 다시 시도하지 마세요.'
    }
  }
  // The existing replace operation uses the same keepOriginal store as command backups.
  await record('apply', '고침', change)
  form.check = true
  for (const [key, entry] of filled ?? []) {
    const previous = form.filled.get(key)
    if (previous) {
      previous.saved += entry.saved
      previous.facts.push(...entry.facts)
    } else {
      form.filled.set(key, entry)
    }
  }
  if (filled) {
    turn.documentChanges ??= new Map()
    const path = [...parts, change.name].join(' / ')
    rememberEvidence(
      turn,
      path,
      [...form.filled.values()].flatMap((entry) => entry.facts)
    )
    const notes = new Set(turn.documentChanges.get(path))
    for (const line of (result.notice ?? '').split('\n')) {
      if (/^(계산:|빈칸을 채운 뒤)/.test(line)) {
        notes.add(line)
      }
    }
    turn.documentChanges.set(path, [...notes])
  }
  if (!state.originals.has(file)) {
    state.originals.set(file, change.hash)
  }
  state.issued = issued
  return result
}

function editKey(id) {
  const key = typeof id === 'string' && id.startsWith('hwpx:') ? id.slice('hwpx:'.length) : ''
  if (!/^[0-9a-f-]{36}$/.test(key)) {
    throw new Error('되돌릴 문서를 확인해 주세요.')
  }
  return key
}

export async function hwpxEditState({ id, profile, catalog, folders, signal }) {
  const key = editKey(id)
  const row = catalog.data.folders.find((item) =>
    activeEdits(profile, item.root).some((entry) => entry.id === key)
  )
  return row ? folders.run(row.root, 'editState', [key], signal) : savedState(profile, key)
}

export async function undoHwpxEdit({
  id,
  profile,
  catalog,
  folders,
  signal,
  activity,
  filesChanged
}) {
  const key = editKey(id)
  for (const row of catalog.data.folders) {
    const latest = activeEdits(profile, row.root).at(-1)
    if (latest?.id !== key || latest.action !== 'replace' || !/\.hwpx$/i.test(latest.name)) {
      continue
    }
    checkRoom(row.root)
    const state = await folders.run(row.root, 'restore', [key], signal)
    filesChanged()
    activity.record(row.name, '되돌림', state.restored)
    return {
      id,
      at: new Date().toISOString(),
      remaining: 0,
      undoable: false,
      files: [
        {
          name: latest.name,
          location: row.name,
          reason: '고치기 전 문서로 되돌렸습니다.',
          restored: true
        }
      ]
    }
  }
  const listed = catalog.data.folders.some((row) =>
    activeEdits(profile, row.root).some((entry) => entry.id === key)
  )
  if (!listed && savedState(profile, key) === 'kept') {
    throw new Error(
      '이 문서가 있던 폴더를 목록에서 찾지 못해 되돌리지 못했습니다. 고치기 전 문서는 보관되어 있습니다.'
    )
  }
  throw new Error(
    '가장 최근에 고친 문서부터 되돌려 주세요. 이미 되돌렸다면 처음 문서가 남아 있습니다.'
  )
}
