import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { intakeName } from './catalog.mjs'
import { requireSafe } from './folder.mjs'
import { safeRoot } from './locations.mjs'

export function desktopFolders(desktop, profile, places, name, reuse, registered) {
  requireSafe(desktop && desktop === places.known[0], '바탕 화면 위치를 확인해 주세요.')
  requireSafe(
    typeof name === 'string' &&
      name.trim() === name &&
      name.length > 0 &&
      name.length <= 60 &&
      !/^[.= ]|[. ]$|[<>:"/\\|?*]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name) &&
      !/\p{Cc}/u.test(name) &&
      name !== intakeName,
    '작업 폴더 이름을 1~60자로 적어 주세요. 정리할 파일과는 다른 이름이어야 합니다.'
  )
  function inspect(title, other, exclude = '') {
    for (let i = 1; i <= 100; i++) {
      const label = i === 1 ? title : `${title} (${i})`
      const path = join(desktop, label)
      if (exclude && exclude.toLowerCase() === path.toLowerCase()) {
        continue
      }
      const found = lstatSync(path, { throwIfNoEntry: false })
      if (found && other) {
        continue
      }
      if (found && (!found.isDirectory() || found.isSymbolicLink())) {
        return { label, path, conflict: true, blocked: true }
      }
      return {
        label,
        path: safeRoot(path, profile, places, { allowMissingLeaf: true }),
        conflict: !!found,
        blocked: false
      }
    }
    throw new Error('같은 이름이 많습니다. 다른 이름을 적어 주세요.')
  }
  const another = reuse === 'another'
  const input = registered ? undefined : inspect(intakeName, another)
  const work = inspect(name, another, input?.path ?? registered)
  const taken = [input, work].filter((item) => item?.conflict)
  if (taken.length && (reuse !== 'existing' || taken.some((item) => item.blocked))) {
    return {
      conflict: {
        names: taken.map((item) => item.label),
        blocked: taken.some((item) => item.blocked)
      }
    }
  }
  function ensure(item) {
    if (!item.conflict) {
      mkdirSync(item.path)
    }
    return safeRoot(item.path, profile, places)
  }
  const intake = input ? ensure(input) : undefined
  try {
    return { intake, root: ensure(work) }
  } catch (error) {
    if (!intake) {
      throw error
    }
    return { intake, partial: true }
  }
}
