import { sourceMatch } from './approval-facts.mjs'
import { remainingBlanks } from './hwpx-fill.mjs'
import { hwpxHints, hwpxPreview, hwpxSource } from './hwpx-source.mjs'
import { saveApproval } from './hwpx-approval.mjs'
import { DraftError } from './hwpx-draft.mjs'
import { parentPort, workerData } from 'node:worker_threads'
import { isNativeHome, nativeHomeRoot, NativeHomeFiles } from './native-home.mjs'
import { createRequire } from 'node:module'
import { desktopFolders } from './desktop.mjs'
import { prepareIntake } from './intake.mjs'
import { workroomMarker } from './workroom-root.mjs'
import { editState } from './edit-state.mjs'
import { adoptRecords, moveRecords, setAside } from './folder-records.mjs'
import { MissingDrive, resumeWorkroom } from './resume-workroom.mjs'
import { relocate, restore, scanFiles } from './arrange.mjs'
import { arrange, recover, undo } from './grouping.mjs'
import {
  commandInventory,
  storeCommandOriginals,
  restoreCommandOriginals,
  settleCommand
} from './command-backup.mjs'
import { lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { FolderFiles, folder, requireSafe, documentPath, excerpt, withFile } from './folder.mjs'
import { writePicture, usePicture } from './picture-files.mjs'
import { driveOf, explain, localOnly, safeRoot } from './locations.mjs'

const windows = createRequire(import.meta.url)('@orca/windows-security')
const { profile, places } = workerData
let records = profile
async function drive(raw) {
  const letter = driveOf(raw)
  const [target] = await windows.driveConnectionsAsync(letter)
  if (target === '') {
    throw new MissingDrive('드라이브가 없습니다. 연결을 확인한 뒤 다시 골라 주세요.')
  }
  if (target !== `${letter}:`) {
    throw new Error(localOnly)
  }
}
async function verify(raw) {
  await drive(raw)
  return safeRoot(raw, profile, places)
}
parentPort.on('message', async ({ root, method, args, stopped }) => {
  if (method === 'close') {
    parentPort.close()
    return
  }
  try {
    if (method === 'resumeWorkroom' && !workerData.nativeMode) {
      const result = await resumeWorkroom(profile, root, verify, ...args)
      if (result.root) {
        process.env.JBAI_WORKROOM = result.root
        records = result.records
      }
      parentPort.postMessage({ result })
      return
    }
    if (method === 'missing' || method === 'recreate') {
      await drive(root)
      const candidate = safeRoot(root, profile, places, { allowMissingLeaf: true })
      const missing = !lstatSync(candidate, { throwIfNoEntry: false })
      if (method === 'recreate' && missing) {
        mkdirSync(candidate)
        safeRoot(candidate, profile, places)
      }
      parentPort.postMessage({ result: missing })
      return
    }
    if (method === 'desktopFolders') {
      await drive(root)
      parentPort.postMessage({ result: desktopFolders(root, profile, places, ...args) })
      return
    }
    if (method === 'intake') {
      await drive(root)
      parentPort.postMessage({ result: prepareIntake(root, profile, places, args[0]) })
      return
    }
    const command = ['commandPlan', 'commandStore', 'commandSettle', 'commandRestore'].includes(
      method
    )
    const sorting =
      workerData.nativeMode === true &&
      (command || ['scan', 'arrange', 'recover', 'undo'].includes(method))
    const home =
      (workerData.nativeMode === true || command || method === 'inlinePicture') &&
      (command ||
        sorting ||
        [
          'verifyPicture',
          'inlinePicture',
          'writePicture',
          'usePicture',
          'read',
          'pages',
          'showHangul',
          'approval',
          'hwpx'
        ].includes(method)) &&
      isNativeHome(profile, root)
    if (home) {
      await drive(root)
    }
    const path = home ? nativeHomeRoot(profile, root) : await verify(root)
    if (Atomics.load(stopped, 0)) {
      throw new Error('연결이 끝났습니다. 목록에서 다시 열어 주세요.')
    }
    const history = sorting ? join(profile, 'orca-sorting') : records
    if (sorting) {
      mkdirSync(history, { recursive: true })
      requireSafe(lstatSync(history).isDirectory())
    }
    const files = home
      ? new NativeHomeFiles(profile, path, places, history)
      : new FolderFiles(history, path, places)
    const target = sorting
      ? async (destination) => {
          const source = files.root()
          requireSafe(dirname(destination) === source)
          const name = basename(destination)
          requireSafe(!home || !/^(memory|skills)$/i.test(name))
          return folder(source, [name])
        }
      : verify
    let result
    switch (method) {
      case 'commandPlan':
        result = commandInventory(files, args[0], stopped)
        break
      case 'commandStore':
        result = storeCommandOriginals(files, args[0], stopped)
        break
      case 'commandSettle':
        result = settleCommand(files, ...args)
        break
      case 'commandRestore':
        result = restoreCommandOriginals(files, args[0], stopped)
        break
      case 'writePicture':
        result = writePicture(files, args[0], args[1])
        break
      case 'inlinePicture':
        result = usePicture(files, args[0], false)
        break
      case 'usePicture':
        result = usePicture(files, args[0], args[1])
        break
      case 'remainingBlanks': {
        const [parts, name, filled] = args
        const file = documentPath(files.root(), parts, name)
        result = withFile(file, 200 * 1024 * 1024, (fd) =>
          remainingBlanks(readFileSync(fd), filled)
        )
        break
      }
      case 'mailEvidence': {
        const [name, values] = args
        const text = /\.pdf$/i.test(name)
          ? (await files.pages([], name)).map((page) => page.text).join('\n')
          : excerpt(documentPath(files.root(), [], name))
        result = values.map((value) => sourceMatch(text, value))
        break
      }
      case 'hasIntakeFiles':
        result = readdirSync(files.root(), { withFileTypes: true }).some(
          (entry) => entry.isFile() && entry.name !== workroomMarker
        )
        break
      case 'scan':
        result = scanFiles(
          files,
          home
            ? readdirSync(path).filter((name) =>
                /^(?:\.|(?:SOUL|MEMORY|AGENTS|CLAUDE)\.md$|bot\.json$)/i.test(name)
              )
            : []
        )
        break
      case 'verify':
      case 'verifyPicture':
        result = path
        break
      case 'recover':
        result = await recover(files, args[0], target)
        break
      case 'arrange':
        result = await arrange(files, ...args, target, stopped)
        break
      case 'relocate':
        result = relocate(files, args[0], args[1], args[2], stopped, args[3])
        break
      case 'restore':
        result = restore(files, args[0])
        break
      case 'moveRecords':
        result = moveRecords(records, ...args)
        break
      case 'setAside':
        result = setAside(records, args[0])
        break
      case 'adoptRecords':
        result = adoptRecords(records, path, args[0])
        break
      case 'approval':
        result = await saveApproval(files, ...args)
        break
      case 'hwpxSource':
        result = hwpxSource(files.root(), ...args)
        break
      case 'hwpxHints':
        result = hwpxHints(files.root(), ...args)
        break
      case 'hwpxPreview':
        result = hwpxPreview(files.root(), ...args)
        break
      case 'editState':
        result = editState(files, args[0])
        break
      case 'undo':
        result = await undo(files, ...args, target, stopped)
        break
      default:
        result = await files[method](...args)
    }
    if (method === 'scan' || method === 'inspect') {
      const listing = method === 'scan' ? result.files : result
      for (const entry of listing) {
        if (!/\.pdf$/i.test(entry.name) || (method === 'scan' && !entry.hash)) {
          continue
        }
        if (Atomics.load(stopped, 0)) {
          throw new Error('정리를 중지했습니다.')
        }
        try {
          const [page] = await files.pages(method === 'scan' ? [] : args[0], entry.name, true)
          entry.text = page.text.trim().slice(0, 1800)
          if (!entry.text) {
            throw new Error('첫 쪽에 읽을 수 있는 글이 없습니다.')
          }
          delete entry.blocked
          delete entry.nameOnly
          delete entry.notice
          delete entry.reason
        } catch (e) {
          if (method === 'scan' && entry.hash) {
            entry.nameOnly = true
            entry.notice = '첫 쪽을 읽지 못했습니다. 이름만 보고 분류하고 모호하면 남기세요.'
            delete entry.text
            continue
          }
          delete entry.hash
          delete entry.nameOnly
          delete entry.notice
          entry.blocked = true
          entry.reason = explain(e)
        }
      }
    }
    parentPort.postMessage({ result })
  } catch (error) {
    parentPort.postMessage({ error: explain(error), draft: error instanceof DraftError })
  }
})
