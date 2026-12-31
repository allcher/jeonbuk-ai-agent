import { existsSync } from 'node:fs'
import {
  activeEdits,
  backupFile,
  check,
  digest,
  documentPath,
  editHistory,
  wasRestored
} from './folder.mjs'

export function savedState(profile, id) {
  if (wasRestored(profile, id)) {
    return 'restored'
  }
  return existsSync(backupFile(profile, id)) ? 'kept' : 'gone'
}

/** Whether an edit can still be undone, from the document and its kept original. */
export function editState(files, id) {
  const root = files.root()
  const entries = activeEdits(files.profile, root)
  const last = entries.at(-1)
  if (last?.id === id && last.action === 'replace') {
    const file = documentPath(root, last.category, last.name)
    // The app stopped after the document was back but before its record closed: close it now.
    if (
      wasRestored(files.profile, id) ||
      (check(file, false, true) && digest(file) === last.hash)
    ) {
      files.closeRestored(editHistory(files.profile, root), entries)
    }
  }
  return savedState(files.profile, id)
}
