import type { TreeNode } from '@/lib/files/explorer/file-explorer-types'
import { schoolDesktop } from './mode'

export type HangulLocation = { id: string; name: string; folders: string[] }
export const hangulEvent = 'school-open-hangul'

export function openHangul(node: TreeNode): boolean {
  if (
    !schoolDesktop ||
    node.isDirectory ||
    node.isSymlink ||
    node.outsideProject ||
    node.operationOwner?.kind !== 'local' ||
    !/\.hwpx?$/i.test(node.name)
  ) {
    return false
  }
  const folders = node.relativePath.split(/[\\/]/)
  if (
    folders.pop() !== node.name ||
    folders.some((part) => !part || part === '.' || part === '..')
  ) {
    return false
  }
  const tail = [...folders, node.name].join('/')
  if (!node.path.replaceAll('\\', '/').endsWith(`/${tail}`)) {
    return false
  }
  const id = node.path.slice(0, -(tail.length + 1))
  if (!id) {
    return false
  }
  return !window.dispatchEvent(
    new CustomEvent<HangulLocation>(hangulEvent, {
      detail: { id, name: node.name, folders },
      cancelable: true
    })
  )
}
