import { randomUUID } from 'node:crypto'
import { assessment, assessmentPlan, checkDraft } from './assessment.mjs'
import { printedPages, searchStandards, standard } from './search.mjs'

const cancelled = '선택을 취소했어요. 파일을 만들지 않았어요. 다시 묻지 마세요.'
const expired = '선택이 끝났어요. 성취기준을 다시 찾아 주세요.'

function namesFor(files, { topic, code }) {
  const used = new Set(files.map((file) => file.name))
  const base = topic
    .replace(/[\\/:*?"<>|]/gu, ' ')
    .trim()
    .slice(0, 45)
  for (let i = 1; i <= 201; i++) {
    const suffix = i === 1 ? '' : ` (${i})`
    const names = [
      `${base} ${code} 교사용 평가${suffix}.hwpx`,
      `${base} 학생용 활동지${suffix}.hwpx`
    ]
    if (names.every((name) => !used.has(name))) {
      return names
    }
  }
  throw new Error('같은 이름의 평가 자료가 많아요. 작업 폴더를 확인해 주세요.')
}

export function createStandards(changed) {
  const pending = new Map()
  const selected = new WeakMap()
  const generated = new WeakSet()

  function ask({ row, signal }, current, query, requestSignal) {
    if (row.role !== 'folder') {
      throw new Error('수업 폴더봇에게 성취기준 찾기와 평가 자료 만들기를 함께 부탁해 주세요.')
    }
    if ([...pending.values()].some((entry) => entry.owner === signal)) {
      throw new Error('이미 선생님의 선택을 기다리고 있어요. 다시 묻지 마세요.')
    }
    selected.delete(signal)
    const match = searchStandards(query, row.name)
    if (!match.items.length) {
      return match
    }
    const id = randomUUID()
    const choice = { id, folder: row.name, ...match }
    const stop = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal
    return new Promise((resolve) => {
      function cancel() {
        finish([])
      }
      function finish(codes) {
        if (!pending.delete(id)) {
          return
        }
        clearTimeout(timer)
        stop.removeEventListener('abort', cancel)
        const items = match.items.filter((item) => codes.includes(item.code))
        if (items.length && !stop.aborted) {
          selected.set(signal, { current, codes: items.map((s) => s.code), root: row.root })
          resolve({
            selected: items,
            ...assessmentPlan(items),
            notice:
              '선생님이 골랐어요. 쪽 번호는 모두 고시 별책에 인쇄된 쪽입니다. 학생 활동과 고른 기준에 맞게 평가 과제와 상·중·하 초안을 써서 school_assessment를 한 번 부르세요. 번호와 원문은 옮겨 적지 마세요.'
          })
        } else {
          resolve({ selected: [], notice: cancelled })
        }
        changed()
      }
      const timer = setTimeout(cancel, 5 * 60 * 1000)
      timer.unref()
      pending.set(id, { choice, finish, owner: signal })
      if (stop.aborted) {
        cancel()
      } else {
        stop.addEventListener('abort', cancel, { once: true })
        changed()
      }
    })
  }

  function answer({ id, codes }) {
    const entry = pending.get(id)
    if (
      !entry ||
      !Array.isArray(codes) ||
      new Set(codes).size !== codes.length ||
      codes.some((code) => !entry.choice.items.some((item) => item.code === code))
    ) {
      throw new Error('카드에 있는 성취기준을 다시 골라 주세요.')
    }
    entry.finish(codes)
  }

  async function make({ row, signal }, current, args, list, save) {
    const picked = selected.get(signal)
    if (!picked || picked.current !== current || row.root !== picked.root || signal.aborted) {
      throw new Error('먼저 성취기준 카드에서 선생님이 고른 항목이 있어야 해요.')
    }
    const docs = assessment(picked.codes, args)
    selected.delete(signal)
    const selectedItems = picked.codes.map(standard)
    const first = selectedItems[0]
    const names = namesFor((await list()).files, first)
    const saved = []
    for (const [i, doc] of docs.entries()) {
      const file = { name: names[i], blocks: doc.blocks, worksheet: doc.worksheet === true }
      generated.add(file)
      try {
        if (signal.aborted) {
          throw new Error(expired)
        }
        const result = await save(file)
        saved.push(result.name)
      } catch (error) {
        if (saved.length) {
          throw new Error(
            `${saved[0]}만 만들었어요. 학생용 활동지는 저장하지 못했어요. 폴더를 확인해 주세요.`,
            { cause: error }
          )
        }
        throw error
      }
    }
    const others = picked.codes.length > 1 ? ` 외 ${picked.codes.length - 1}개` : ''
    return {
      files: saved,
      firstLine: `${first.code} “${first.text}”${others} 기준으로 만들었습니다. 출처는 ${printedPages(selectedItems)}입니다.`,
      notice:
        '답 첫 줄에 firstLine을 한 글자도 바꾸지 말고 그대로 넣으세요. 다음 줄에 두 파일 이름을 알려 주세요. 상·중·하 기준은 선생님이 고칠 초안이에요.'
    }
  }

  return {
    ask,
    make,
    answer,
    choice: () => pending.values().next().value?.choice,
    check(input) {
      if (!generated.has(input)) {
        checkDraft(input)
      }
    }
  }
}

export function connectStandards(desk, rooms) {
  if (!rooms.standards) {
    return
  }
  const handle = desk.handle
  desk.handle = async (input, window) => {
    if (input?.action === 'standardAnswer') {
      rooms.standards.answer(input)
      return desk.snapshot()
    }
    if (input?.action === 'standardChoices') {
      return { ...desk.snapshot(), standardChoice: rooms.standards.choice() }
    }
    return handle(input, window)
  }
}
