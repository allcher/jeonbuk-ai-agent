import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { savedState } from './edit-state.mjs'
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
    worker.once('message', (message) =>
      message.error ? reject(new Error(message.error)) : resolve(message)
    )
    worker.once('exit', () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      fail()
    })
  })
}

export async function runHwpxTool({
  repo,
  tool,
  root,
  row,
  args,
  parts,
  run,
  permitted,
  record,
  signal
}) {
  checkRoom(root)
  const verified = await run('verify')
  checkRoom(verified)
  const { result, change } = await analyze(repo, { tool, root: verified, parts, args }, signal)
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
  if (!(await permitted(request))) {
    return {
      status: 'declined',
      notice: '허락을 받지 못해 문서를 그대로 두었습니다. 다시 시도하지 마세요.'
    }
  }
  // The existing replace operation uses the same keepOriginal store as command backups.
  await record('apply', '고침', change)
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
