import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { DraftError } from './hwpx-draft.mjs'

// Sorting, assessment documents and batch undo already notify through the workspace controller.
const fileWrites = new Set([
  'create',
  'mkdir',
  'apply',
  'relocate',
  'restore',
  'cartReport',
  'writePicture'
])

export function openWorkspaceService(
  repo,
  profile,
  places,
  { nativeMode = false, filesChanged } = {}
) {
  const worker = new Worker(join(repo, 'src/main/jeonbuk/workspace-worker.mjs'), {
    workerData: { profile, places, nativeMode }
  })
  let failed = false
  let pending
  function stop() {
    failed = true
    pending?.reject(new Error('폴더 처리가 중단됐습니다. 앱을 다시 열어 주세요.'))
    pending = undefined
  }
  worker.on('error', stop)
  worker.on('exit', stop)
  const exited = new Promise((resolve) => worker.once('exit', resolve))
  worker.on('message', ({ result, error, draft }) => {
    if (error) {
      pending?.reject(draft ? new DraftError(error) : new Error(error))
    } else {
      pending?.resolve(result)
    }
    pending = undefined
  })
  let queue = Promise.resolve()
  let closing
  function run(root, method, args = [], signal) {
    if (closing) {
      return Promise.reject(new Error('작업 폴더를 닫고 있습니다.'))
    }
    const result = queue.then(async () => {
      if (failed) {
        throw new Error('폴더를 사용할 수 없습니다. 앱을 다시 열어 주세요.')
      }
      signal?.throwIfAborted()
      const stopped = new Int32Array(new SharedArrayBuffer(4))
      const cancel = () => Atomics.store(stopped, 0, 1)
      signal?.addEventListener('abort', cancel, { once: true })
      try {
        const value = await new Promise((resolve, reject) => {
          pending = { resolve, reject }
          worker.postMessage({ root, method, args, stopped })
        })
        if (fileWrites.has(method)) {
          filesChanged?.()
        }
        return value
      } finally {
        signal?.removeEventListener('abort', cancel)
      }
    })
    queue = result.catch(() => {})
    return result
  }
  function close(timeoutMs = 15000) {
    if (closing) {
      return closing
    }
    // Only the queue knows when a replacement has finished writing the new file.
    const drained = queue.then(() => {
      if (!failed) {
        worker.postMessage({ method: 'close' })
      }
      return exited
    })
    let timer
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => {
        console.warn('파일 처리가 끝나지 않아 작업 스레드를 강제로 종료합니다.')
        stop()
        void worker.terminate().catch((error) => console.warn('파일 스레드 종료 실패', error))
        worker.unref()
        resolve()
      }, timeoutMs)
    })
    closing = Promise.race([drained, deadline]).finally(() => clearTimeout(timer))
    return closing
  }
  return { verify: (path) => run(path, 'verify'), run, close }
}
