import { contents, documentPath, excerpt } from './folder.mjs'
import { loadReader } from './documents.mjs'
import { checkDraft, DraftError, requireReady } from './hwpx-draft.mjs'
import { defaultFont, documentFonts } from './hwpx-fonts.mjs'
import { listPictures, readPicture } from './hwpx-photo.mjs'
import { makeHwpx } from './hwpx.mjs'
import { shortLastPage } from './hwpx-pages.mjs'
import { readOriginal } from './hwpx-polish.mjs'
import { polishing, requestedScope } from './hwpx-partial.mjs'
import { rewrites } from './hwpx-rewrite.mjs'
import { draftHistory } from './hwpx-history.mjs'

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

export function hwpxHints(root, parts, name) {
  const text = excerpt(documentPath(root, parts, name))
  const original = readOriginal(text)
  if (original.polished) {
    return ''
  }
  return rewrites(original)
    .slice(0, 8)
    .map(({ hint }) => hint)
    .join('\n')
}

export function hwpxPreview(root, parts, name, blocks, worksheet, font) {
  const photo = (file) => readPicture(root, parts, file)
  const Reader = loadReader()
  const doc = new Reader(makeHwpx(blocks, worksheet, name, { font, photo }))
  try {
    return shortLastPage(doc)
  } finally {
    doc.free()
  }
}

/** Remembers, for each conversation, which document was made from which and what was refused. */
export function createDrafts() {
  const memories = new WeakMap()
  function memory(signal) {
    if (!memories.has(signal)) {
      memories.set(signal, { history: draftHistory(), reviews: new Map(), read: new Set() })
    }
    return memories.get(signal)
  }
  return {
    replay(signal, messages) {
      memory(signal).history.replay(messages ?? [])
    },
    async advise(reply, source, signal, folders, load) {
      const { history, read } = memory(signal)
      const key = JSON.stringify([folders, reply.name])
      const context = history.resolve({ original: reply.name, folders })
      // Reading precedes the save call. Offer rewriting hints without deciding how to save.
      const asked = context.request ?? source
      if (
        read.has(key) ||
        context.followUp ||
        !/다듬|손질|손봐/u.test(asked) ||
        requestedScope(asked) === 'partial'
      ) {
        return
      }
      const hints = await load()
      read.add(key)
      if (hints) {
        reply['고쳐 쓸 문장'] = hints
      }
    },
    async check(args, source, signal, load, preview) {
      const { history, reviews } = memory(signal)
      const { original: resolved, followUp, request, ambiguous, previous } = history.resolve(args)
      const asked = request ?? source
      const full = polishing(asked, args.scope)
      const replacingPart =
        args.replace === true &&
        !full &&
        !ambiguous &&
        /넣어|추가|바꿔|고쳐|수정|옮겨|빼\s*줘|삭제/u.test(asked)
      const original = resolved ?? (replacingPart ? args.name : undefined)
      if (original === undefined && (ambiguous || (full && /\.hwpx?\b/i.test(source)))) {
        throw new DraftError(
          '문서를 저장하지 않았습니다. 있던 문서를 다듬는 일이면 original에 그 파일 이름을 적고, 새로 쓰는 문서면 original을 빈 글자로 두어 다시 보내 주세요.'
        )
      }
      const photos = Array.isArray(args.blocks) && args.blocks.some((b) => b?.type === 'photo')
      const found = original || photos ? await load(original || undefined) : { pictures: [] }
      const polish = original ? found : undefined
      // Compare the saved order, including any automatic formatting. The named original still
      // supplies the facts when the previous result has since been moved or deleted.
      let baseline
      if (polish && !full && previous) {
        try {
          baseline = readOriginal((await load(previous)).text)
        } catch {
          baseline = undefined
        }
      }
      const key = JSON.stringify([args.folders ?? [], original])
      const refused = reviews.get(key) ?? new Map()
      const continuing = polish && (followUp || readOriginal(polish.text).polished)
      const pending = polish && full && !continuing && !refused.has('style') ? [] : undefined
      if (polish) {
        reviews.set(key, refused)
      }
      // The conversation may hold only the request, or an excerpt of a long original.
      const facts = polish ? `${source}\n${polish.text}` : source
      const {
        blocks,
        notes,
        restored,
        kept: putBack,
        changes
      } = checkDraft(args, facts, {
        polish,
        pictures: found.pictures,
        refused,
        pending,
        followUp: continuing,
        full,
        request: asked,
        baseline,
        asked: source
      })
      const kept = documentFonts.includes(found.font) ? found.font : undefined
      const font = args.font ?? kept ?? defaultFont
      if (pending) {
        if (await preview(blocks, font)) {
          pending.push(
            '마지막 쪽이 3분의 1 이하입니다. 내용을 지키며 군더더기를 줄이거나 설명 묶음을 옮기세요.'
          )
        }
        requireReady(pending)
      }
      const lines = [
        ...putBack.map((line) => `원문의 ‘${line}’ 줄이 빠져 첫 줄 아래에 그대로 넣었습니다.`),
        ...(restored ? [`원문처럼 ‘(예시)’ 같은 표시를 ${restored}곳에 다시 붙였습니다.`] : []),
        ...(notes.length || changes.length
          ? [
              '선생님께 드리는 답과 만능봇 답장에 아래 줄을 빠짐없이 그대로 넣으세요.',
              ...[...notes, ...changes].map((note) => `- ${note}`)
            ]
          : [])
      ]
      return {
        blocks,
        font,
        saved() {
          history.remember(args, original)
          reviews.delete(key)
          return changes
        },
        tell: lines.length ? lines.join('\n') : undefined
      }
    }
  }
}
