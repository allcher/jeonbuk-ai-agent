import { gunzipSync } from 'node:zlib'
import { license, compressed } from './vendor/three-0.160.1.mjs'

const marker = '<script data-school-lib="three"></script>'
const start = '<script data-school-embedded="three@0.160.1">'
let embedded
function three() {
  if (!embedded) {
    const source = gunzipSync(Buffer.from(compressed, 'base64')).toString('utf8')
    embedded = `${start}\n/*\n${license}\n*/\n${source}\n</script>`
  }
  return embedded
}

export function lessonSource(html) {
  html = html.replace(
    /data-school-picture="(수업 그림 [^"]{1,40}\.png)" src="data:image\/jpeg;base64,[A-Za-z0-9+/=]+"/g,
    'src="그림:$1"'
  )
  return html.includes(start) ? html.replace(three(), () => marker) : html
}

export function includeLessonLibrary(html) {
  if (!/data-school-lib\b/i.test(html)) {
    return html
  }
  const tag = /<script\s+data-school-lib\s*=\s*(?:"three"|'three'|three)\s*>\s*<\/script\s*>/i
  const rest = html.replace(tag, '')
  if (/<script\b[^>]*\sdata-school-lib\b/i.test(rest) || html.includes(start)) {
    throw new Error(
      '3D 라이브러리는 <script data-school-lib="three"></script> 한 번만 넣어 주세요.'
    )
  }
  return html.replace(tag, three)
}
