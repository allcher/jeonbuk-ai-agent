import { contents, documentPath, excerpt } from './folder.mjs'
import { loadReader } from './documents.mjs'
import { checkDraft, DraftError } from './hwpx-draft.mjs'
import { defaultFont, documentFonts } from './hwpx-fonts.mjs'
import { listPictures } from './hwpx-photo.mjs'

/** The font most of the text is written in, when it is one we can write with. */
function bodyFont(bytes) {
  const Reader = loadReader()
  const doc = new Reader(bytes)
  try {
    const letters = new Map()
    for (let p = 0; p < Math.min(doc.getParagraphCount(0), 400); p++) {
      const length = doc.getParagraphLength(0, p)
      if (length) {
        const { fontFamily } = JSON.parse(doc.getCharPropertiesAt(0, p, Math.floor(length / 2)))
        letters.set(fontFamily, (letters.get(fontFamily) ?? 0) + length)
      }
    }
    const [most] = [...letters].sort((a, b) => b[1] - a[1])[0] ?? []
    return most
  } finally {
    doc.free()
  }
}

/** What a new document has to agree with: the original's words and font, and the pictures nearby. */
export function hwpxSource(root, parts, name) {
  const pictures = listPictures(root, parts)
  if (!name) {
    return { pictures }
  }
  const file = documentPath(root, parts, name)
  return {
    pictures,
    text: excerpt(file),
    font: /\.hwpx?$/i.test(name) ? bodyFont(contents(file)) : undefined
  }
}

const polishing = /다듬|매만|손봐|손질|보기 좋게|한눈에|읽기 쉽게/

/** Remembers, for each conversation, which document was made from which and what was refused. */
export function createDrafts() {
  const memories = new WeakMap()
  return {
    async check(args, source, signal, load) {
      if (!memories.has(signal)) {
        memories.set(signal, { originals: new Map(), refused: new Map() })
      }
      const { originals, refused } = memories.get(signal)
      const title = Array.isArray(args.blocks)
        ? args.blocks.find((block) => block?.type === 'title')?.text
        : undefined
      const original = args.original ?? originals.get(title)
      if (original === undefined && polishing.test(source) && /\.hwpx?\b/i.test(source)) {
        throw new DraftError(
          '문서를 저장하지 않았습니다. 있던 문서를 다듬는 일이면 original에 그 파일 이름을 적고, 새로 쓰는 문서면 original을 빈 글자로 두어 다시 보내 주세요.'
        )
      }
      const photos = Array.isArray(args.blocks) && args.blocks.some((b) => b?.type === 'photo')
      const found = original || photos ? await load(original || undefined) : { pictures: [] }
      const polish = original ? found : undefined
      // The conversation may hold only the request, or an excerpt of a long original.
      const facts = polish ? `${source}\n${polish.text}` : source
      const {
        blocks,
        notes,
        restored,
        kept: putBack
      } = checkDraft(args, facts, {
        polish,
        pictures: found.pictures,
        refused,
        asked: source
      })
      if (original && title) {
        originals.set(title, original)
      }
      const kept = documentFonts.includes(found.font) ? found.font : undefined
      const lines = [
        ...putBack.map((line) => `원문의 ‘${line}’ 줄이 빠져 첫 줄 아래에 그대로 넣었습니다.`),
        ...(restored ? [`원문처럼 ‘(예시)’ 같은 표시를 ${restored}곳에 다시 붙였습니다.`] : []),
        ...(notes.length
          ? [
              '선생님께 드리는 답에 아래 줄을 빠짐없이 그대로 넣으세요.',
              ...notes.map((note) => `- ${note}`)
            ]
          : [])
      ]
      return {
        blocks,
        font: args.font ?? kept ?? defaultFont,
        tell: lines.length ? lines.join('\n') : undefined
      }
    }
  }
}
