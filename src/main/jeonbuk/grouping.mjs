import { lstatSync, rmdirSync } from 'node:fs'
import { identity } from './workroom.mjs'
import { join } from 'node:path'
import { folder, read, requireSafe, save, segment } from './folder.mjs'
import * as sorting from './arrange.mjs'
import { sortingDetails } from './intake.mjs'

const journal = (files) => join(files.profile, 'school-groups.json')
function current(files, group) {
  try {
    const path = folder(files.root(), [group.label])
    return group.root === path && identity(path) === group.identity
  } catch {
    return false
  }
}
function removeEmpty(files, groups) {
  for (const group of groups) {
    if (group.created && current(files, group)) {
      try {
        rmdirSync(group.root)
      } catch (error) {
        if (!['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(error.code)) {
          throw error
        }
      }
    }
  }
}
function groupsFor(files, record) {
  return record?.root === files.root() ? record.groups.filter((group) => current(files, group)) : []
}
function words(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function topicName(name) {
  return words(name).replace(/ (자료|폴더|파일)$/, '')
}

function topic(name) {
  const parts = topicName(name).split(' ')
  const term = parts.join('')
  if (term.length < 2 || /^\d+$/.test(term)) {
    return
  }
  const labels = [term]
  const tag = parts.at(-1)
  if (parts.length > 1 && /\d$/.test(tag) && term.length - tag.length >= 2) {
    labels.push(tag + parts.slice(0, -1).join(''))
  }
  const alternatives = labels.map((label) => Array.from(label).join(' *')).join('|')
  // '수학여행'에서 '수학'처럼 낱말 일부만 맞으면 보내지 않는다.
  return new RegExp(
    `(?:^| |\\d학년)(?:${alternatives})(?=$| |(?<!\\d)\\d|(?:은|는|이|가|을|를|에서|와|과|의|에|용|로|으로)(?: |$)|활동지|학습지|계획|회의록|자료|안내|평가|수업|일정|사진|보고서)`
  )
}

const subjects = '국어 수학 사회 과학 영어 도덕 체육 음악 미술 실과 통합교과'
  .split(' ')
  .map((name) => ({ name, pattern: topic(name) }))

// 등록하지 않은 학년이나 과목도 파일 이름과 본문이 어긋나는 단서다.
function lessonClues(detail, topics, matches) {
  if (detail.partial) {
    return '표가 길어 일부만 확인했어요. 폴더를 골라 주세요.'
  }
  const text = `${detail.title} ${detail.text ?? ''}`.normalize('NFKC')
  const source = words(text)
  const grades = new Set(
    Array.from(
      text.matchAll(/(?<!\d)([1-6])\s*(?=학\s*년|[~∼·ㆍ–—,-]\s*[1-6]\s*학\s*년)/g),
      (m) => m[1]
    )
  )
  const courses = subjects.filter((s) => s.pattern.test(source)).map((s) => s.name)
  const [grade] = grades
  const [course] = courses
  if (grade && course && grades.size === 1 && courses.length === 1) {
    for (const row of topics) {
      if (row.label === `${grade}학년${course}`) {
        matches.add(row.name)
      }
    }
  }
  const lesson = topics.some(
    (row) =>
      matches.has(row.name) &&
      (/^[1-6]학년/.test(row.label) || subjects.some((s) => row.label === s.name))
  )
  if (lesson || matches.size === 0) {
    if (grades.size > 1) {
      return '여러 학년이 적혀 있어요'
    }
    if (courses.length > 1) {
      return '여러 과목이 적혀 있어요'
    }
  }
  if (
    !detail.image &&
    !matches.size &&
    !grade &&
    course &&
    topics.some((row) => row.label.replace(/^[1-6]학년/, '') === course)
  ) {
    return '학년을 알 수 없어요'
  }
}

function proposedFolder(detail) {
  const title = detail.text?.trim().split(/[\r\n]/, 1)[0] || detail.title
  const topic = title.match(
    /^([가-힣\d ]{1,18}?(?:학년 *[가-힣]{2,4}|동아리|교육|대회|학습|회의|행사|연구회|수업|연수|여행|운동회|발표회|체험))(?=\s|$)/
  )?.[1]
  if (topic) {
    return topic.trim()
  }
  const activity = title.match(
    /^([가-힣]{2,12})\s+(?:연습|공연|신청|행사|준비|활동|모임|안내|계획|운영|일정|평가|수업)/
  )
  return activity?.[1] || '새 자료'
}

function chooseDocument(detail) {
  const { name, unreadable, byTitle, byText, matches } = detail
  if (unreadable) {
    return { name, reason: '내용을 읽지 못했어요' }
  }
  if (detail.doubt) {
    return { name, reason: detail.doubt }
  }
  if (matches.size > 1) {
    return { name, reason: '맞는 폴더가 여러 곳이에요' }
  }
  if (!matches.size) {
    return { name, reason: '맞는 폴더가 없어요', suggestion: proposedFolder(detail) }
  }
  const [recipient] = matches
  if (!byTitle.length && !byText.length) {
    return { name, recipient, reason: '학년과 과목이 맞아요' }
  }
  const reason =
    byTitle.length && byText.length
      ? '이름과 내용이 모두 맞아요'
      : byText.length
        ? '내용에 폴더 이름이 있어요'
        : '이름에 폴더 이름이 있어요'
  return { name, recipient, reason }
}

function choosePhoto(photo, documents) {
  const { name, title, date, matches } = photo
  if (photo.doubt) {
    return { name, reason: photo.doubt }
  }
  const clues = words(title)
    .split(' ')
    .filter(
      (word) =>
        word.length >= 2 &&
        !/^(?:img|image|photo|dscn?|dscf|pxl|screenshot|kakaotalk|사진|그림|캡처|복사본|카메라|촬영|모둠|단체|활동|파일|새폴더|\d+)\d*$/i.test(
          word
        )
    )
  if (!clues.length) {
    return { name, reason: '사진 이름만으로는 알기 어려워요' }
  }
  const related = new Set()
  if (date) {
    const [y, m, d] = date.split('-')
    const stamp = new RegExp(`${y} *[-./_년] *0?${Number(m)} *[-./_월] *0?${Number(d)}(?!\\d)`)
    for (const other of documents) {
      const source = `${other.title} ${other.text}`
      if (
        !other.unreadable &&
        !other.doubt &&
        stamp.test(source) &&
        clues.some((clue) => words(source).split(' ').includes(clue))
      ) {
        for (const folder of other.matches) {
          related.add(folder)
        }
      }
    }
  }
  const possible = new Set([...matches, ...related])
  if (possible.size !== 1) {
    return {
      name,
      reason: possible.size ? '맞는 폴더가 여러 곳이에요' : '사진을 둘 곳이 불분명해요',
      suggestion: possible.size ? undefined : '사진'
    }
  }
  const [recipient] = possible
  return {
    name,
    recipient,
    reason: related.size ? '이름과 촬영일이 문서와 맞아요' : '사진 이름이 폴더와 맞아요'
  }
}

async function classify(files, entries, targets, stopped) {
  const topics = targets.map(({ name }) => ({
    name,
    pattern: topic(name),
    label: topicName(name).replaceAll(' ', '')
  }))
  function matching(value) {
    const text = words(value)
    return topics.filter((t) => t.pattern?.test(text)).map((t) => t.name)
  }
  const details = []
  for (const entry of entries) {
    requireSafe(!Atomics.load(stopped, 0), '정리를 멈췄어요.')
    const detail = await sortingDetails(files, entry)
    const byTitle = matching(detail.title)
    const byText = matching(detail.text ?? '')
    const matches = new Set([...byTitle, ...byText])
    const doubt = !detail.unreadable && lessonClues(detail, topics, matches)
    details.push({
      ...detail,
      name: entry.name,
      byTitle,
      byText,
      matches,
      doubt
    })
  }
  const documents = details.filter((detail) => !detail.image)
  return details.map((detail) =>
    detail.image ? choosePhoto(detail, documents) : chooseDocument(detail)
  )
}

export async function arrange(files, scan, choices, targets, verify, stopped) {
  requireSafe(Array.isArray(choices) && choices.length <= 40)
  if (scan.workroom) {
    const decisions =
      scan.answer || scan.planned ? choices : await classify(files, scan.files, targets, stopped)
    return sorting.arrange(files, scan, decisions, targets, verify, stopped)
  }
  const last = sorting.report(files.profile)
  requireSafe(last?.id === scan.previous, '정리 결과가 바뀌었습니다. 다시 확인해 주세요.')
  const data = read(journal(files)) ?? {}
  const initial = last?.remaining ? groupsFor(files, data[last.id]) : []
  const names = new Set(initial.map((g) => g.label))
  const items = choices.map((input) => {
    const fromName = scan.files.some(
      (file) => file.name === input?.name && file.nameOnly && /\.pdf$/i.test(file.name)
    )
    const choice =
      fromName &&
      typeof input.reason === 'string' &&
      input.reason.trim() &&
      input.reason.length <= 160 &&
      (input.group || input.recipient)
        ? { ...input, reason: `내용은 못 읽고 이름으로 나눴어요. ${input.reason}`.slice(0, 160) }
        : input
    if (!choice?.group || !scan.files.some((f) => f.name === choice.name && f.hash)) {
      return choice
    }
    const label = choice.group
    segment(label)
    requireSafe(
      label.length <= 50 && !choice.recipient,
      '분류 폴더와 작업 폴더 중 한 곳만 정해 주세요.'
    )
    names.add(label)
    return { ...choice, recipient: `정리할 파일 / ${label}` }
  })
  requireSafe(names.size <= 5, '비슷한 종류끼리 다섯 폴더 이내로 묶어 주세요.')
  if (!names.size) {
    return sorting.arrange(files, scan, items, targets, verify, stopped)
  }
  const root = files.root()
  const groups = [...initial]
  const added = []
  try {
    for (const label of names) {
      if (groups.some((g) => g.label === label)) {
        continue
      }
      requireSafe(!Atomics.load(stopped, 0) && files.root() === root)
      const created = !lstatSync(join(root, label), { throwIfNoEntry: false })
      if (created) {
        files.mkdir([], label)
      }
      const dir = folder(root, [label])
      const group = {
        name: `정리할 파일 / ${label}`,
        label,
        root: dir,
        identity: identity(dir),
        created
      }
      added.push(group)
      groups.push(group)
    }
    data.pending = { root, groups, previous: scan.previous }
    save(journal(files), data)
    const result = await sorting.arrange(
      files,
      scan,
      items,
      [...targets, ...groups],
      verify,
      stopped
    )
    data[result.id] = data.pending
    delete data.pending
    if (last?.remaining && data[last.id]?.root === root) {
      delete data[last.id]
    }
    save(journal(files), data)
    return result
  } finally {
    removeEmpty(files, added)
  }
}
export async function recover(files, targets, verify) {
  const data = read(journal(files)) ?? {}
  const pending = data.pending
  const groups = groupsFor(files, pending)
  const found = await sorting.recover(files, [...targets, ...groups], verify)
  if (pending?.root === files.root()) {
    const last = sorting.report(files.profile)
    if (last && last.id !== pending.previous) {
      data[last.id] = pending
    }
    delete data.pending
    save(journal(files), data)
    removeEmpty(files, groups)
  }
  return found
}
export async function undo(files, id, targets, verify, stopped) {
  const data = read(journal(files)) ?? {}
  const groups = groupsFor(files, data[id])
  const result = await sorting.undo(files, id, [...targets, ...groups], verify, stopped)
  removeEmpty(files, groups)
  if (!result.undoable && data[id]) {
    delete data[id]
    save(journal(files), data)
  }
  return result
}
