import { isAbsolute, parse, resolve } from 'node:path'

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
