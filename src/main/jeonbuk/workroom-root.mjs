import { isAbsolute, parse, resolve, win32 } from 'node:path'

export const workroomMarker = '.전북AI-작업실'

export function roomLabel(path, known = []) {
  if (typeof path !== 'string' || !win32.isAbsolute(path)) {
    return path
  }
  const labels = ['바탕 화면', '문서', '다운로드']
  for (const [index, folder] of known.slice(0, labels.length).entries()) {
    if (!folder) {
      continue
    }
    const rest = win32.relative(folder, path)
    if (!win32.isAbsolute(rest) && rest !== '..' && !rest.startsWith('..\\')) {
      return [labels[index], ...rest.split('\\').filter(Boolean)].join(' > ')
    }
  }
  return path
}

export function schoolWorkroom() {
  const root = process.env.JBAI_WORKROOM
  if (!root) {
    return undefined
  }
  const directory = resolve(root)
  if (!isAbsolute(root) || /^[/\\]{2}/.test(root) || directory === parse(directory).root) {
    throw new Error('작업실 위치를 확인해 주세요. 이 컴퓨터의 폴더를 사용해야 합니다.')
  }
  return directory
}
