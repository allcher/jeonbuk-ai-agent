import { existsSync } from 'node:fs'
import { join } from 'node:path'

// Fonts that Windows or Hangul installs, with the file each one comes from.
const files = {
  '맑은 고딕': 'malgun.ttf',
  바탕: 'batang.ttc',
  바탕체: 'batang.ttc',
  돋움: 'gulim.ttc',
  돋움체: 'gulim.ttc',
  굴림: 'gulim.ttc',
  굴림체: 'gulim.ttc',
  궁서: 'batang.ttc',
  함초롬바탕: 'HANBatang.ttf',
  함초롬돋움: 'HANDotum.ttf'
}
export const documentFonts = Object.keys(files)
export const defaultFont = '맑은 고딕'

function installed(font) {
  const { SystemRoot = 'C:\\Windows', LOCALAPPDATA } = process.env
  return [
    join(SystemRoot, 'Fonts'),
    ...(LOCALAPPDATA ? [join(LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')] : [])
  ].some((dir) => existsSync(join(dir, files[font])))
}

export function fontReport(font = defaultFont) {
  const missing = installed(font)
    ? ''
    : ` 이 컴퓨터에 ${font} 글꼴이 없어, 여기서 보는 쪽 그림은 실제 문서와 다를 수 있습니다.`
  return font === defaultFont && !missing ? '' : ` 글꼴은 ${font}입니다.${missing}`
}
