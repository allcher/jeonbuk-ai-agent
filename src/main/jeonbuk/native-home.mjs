import { dirname, join, resolve } from 'node:path'
import { FolderFiles, requireSafe } from './folder.mjs'
import { safeRoot } from './locations.mjs'

export function isNativeHome(profile, root) {
  return (
    typeof root === 'string' && resolve(root) === root && dirname(root) === join(profile, 'bots')
  )
}

export function nativeHomeRoot(profile, root) {
  requireSafe(isNativeHome(profile, root))
  // Keep path, drive and link checks after matching this app's own bot home.
  return safeRoot(root, undefined, { known: [], homes: [], reserved: [] })
}

export class NativeHomeFiles extends FolderFiles {
  constructor(profile, root, places, history = profile) {
    super(history, root, places)
    this.homeProfile = profile
  }
  root() {
    return nativeHomeRoot(this.homeProfile, this.directory)
  }
}
