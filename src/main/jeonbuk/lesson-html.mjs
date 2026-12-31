import { includeLessonLibrary } from './lesson-library.mjs'

const policy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  'media-src data:',
  "worker-src 'none'",
  "frame-src 'none'"
].join('; ')

const head = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off">\n`

export function lessonHtml(text) {
  text = includeLessonLibrary(text)
  return text.startsWith(head) ? text : head + text.replace(/^\s*<!doctype\s+html\s*>/i, '')
}
