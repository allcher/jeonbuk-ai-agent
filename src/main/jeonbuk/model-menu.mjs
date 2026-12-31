import { creditNumber } from './credit-meter.mjs'
import { cleanCatalog, displayModel, modelCache, modelInfo } from './model-catalog.mjs'

const defaults = [
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-2.1',
  'gemini-nano-banana-3',
  'gemini-2.5-flash-image',
  'z-image-turbo',
  'fal-ai/fast-sdxl',
  'bytedance/seedance-1.0-pro/fast'
]
export const inlinePicture = (id) => /^gemini-(?:[\w.-]*image[\w.-]*|nano-banana-[\w.-]+)$/.test(id)
const weight = (id) => (defaults.includes(id) ? defaults.indexOf(id) : defaults.length)
const labels = {
  'gemini-3.1-flash-lite-image': 'Nano Banana 2 Lite',
  'gemini-nano-banana-2.1': 'Nano Banana 2.1',
  'gemini-nano-banana-3': 'Nano Banana 3',
  'gemini-2.5-flash-image': 'Nano Banana',
  'z-image-turbo': 'Z Image Turbo',
  'fal-ai/fast-sdxl': 'SDXL',
  'bytedance/seedance-1.0-pro/fast': 'Seedance 1.0 빠른 판'
}

export function pictureLabel(id) {
  return labels[id] ?? id
}

export function mediaSpec(kind, model) {
  if (kind === 'video') {
    const duration = /ltx-2|hailuo/.test(model) ? 6 : 5
    const resolution = model === 'bytedance/seedance-1.0-pro/fast' ? '480p' : undefined
    return {
      body: { model, parameters: { duration, resolution } },
      size: `${resolution ?? '기본 크기'} · ${duration}초`
    }
  }
  let params
  let size = '정사각형'
  if (/^(z-image-turbo|qwen-image-3\.0)$/.test(model)) {
    size = '1024 × 1024'
  } else if (model.startsWith('gpt-image-')) {
    size = '1024 × 1024'
    params = { size: '1024x1024' }
  } else if (/^(fal-ai\/|ideogram\/|bytedance\/seedream-5)/.test(model)) {
    params = { image_size: 'square' }
  } else {
    params = { aspect_ratio: '1:1' }
  }
  return { body: { model, number_of_images: 1, ...params }, size: `${size} · 1장` }
}

function describe(type, id) {
  if (type === 'llm') {
    return id.includes('haiku')
      ? '간단한 질문과 파일 정리'
      : id.includes('opus')
        ? '긴 계획서와 여러 자료 비교'
        : '문서 작성과 수업 설계'
  }
  if (type === 'video') {
    return /fast|turbo|flash/.test(id) ? '짧은 움직임 시안' : '수업 도입과 과정 설명'
  }
  if (/ideogram|gpt-image/.test(id)) {
    return '표지와 안내 그림'
  }
  if (/fast|turbo|lite/.test(id)) {
    return '활동지에 쓸 간단한 삽화'
  }
  return '수업 장면과 이야기 삽화'
}

export function createModelMenu({ call, session, chat }) {
  let current
  let cache
  let pending
  let disk
  let previous = []
  function bind(profile) {
    disk = modelCache(profile)
    previous = disk.load()
  }
  function known() {
    return cache?.items ?? previous.map(entry)
  }
  function entry(row) {
    const { id, type } = row
    const rates =
      row.pricing?.input !== undefined && row.pricing?.output !== undefined
        ? {
            input: row.pricing.input,
            output: row.pricing.output,
            ...(row.pricing.cache_read !== undefined && { cache: row.pricing.cache_read })
          }
        : undefined
    const text = chat.find((m) => m.id === id)
    return {
      id,
      kind: type,
      label: type === 'llm' ? (text?.label ?? displayModel(id)) : pictureLabel(id),
      description: describe(type, id),
      rates,
      quoteOnly:
        (type === 'image' && !inlinePicture(id)) || (type === 'llm' && id === 'gpt-audio-1.5'),
      size: type === 'llm' ? '' : mediaSpec(type, id).size,
      ...(type === 'llm' ? modelInfo(row) : { group: type === 'image' ? '그림' : '동영상' })
    }
  }
  const selected = new Map()
  const prices = new Map()
  async function models() {
    const signal = session()
    if (current !== signal) {
      current = signal
      selected.clear()
      prices.clear()
      cache = pending = undefined
    }
    if (cache?.expires > Date.now()) {
      return cache.items
    }
    pending ??= call('models/', undefined, signal)
      .then((payload) => {
        signal.throwIfAborted()
        const rows = cleanCatalog(payload.data)
        const items = rows.map(entry)
        items.sort((a, b) => weight(a.id) - weight(b.id))
        previous = rows
        disk?.save(rows)
        cache = { items, expires: Date.now() + 300000 }
        return items
      })
      .catch((error) => {
        signal.throwIfAborted()
        if (!previous.length) {
          throw error
        }
        cache = { items: previous.map(entry), expires: Date.now() + 30000, stale: true }
        return cache.items
      })
      .finally(() => {
        if (current === signal) {
          pending = undefined
        }
      })
    return pending
  }
  async function quote(kind, id, signal) {
    if (!['image', 'video'].includes(kind)) {
      return
    }
    const { body } = mediaSpec(kind, id)
    const result = await call('estimate/', { kind, ...body }, signal)
    const credits = creditNumber(result?.credits)
    if (
      result?.kind === kind &&
      result.model === id &&
      credits !== undefined &&
      ['minimum', 'maximum', 'exact', 'approximate'].includes(result.bound)
    ) {
      return { credits, bound: result.bound }
    }
  }
  async function chosen(kind, requested) {
    const items = await models()
    const id = requested ?? selected.get(kind)
    const row = items.find(
      (item) => item.kind === kind && !item.quoteOnly && (!id || item.id === id)
    )
    if (!row) {
      throw new Error('쓸 수 있는 모델을 찾지 못했습니다. 모델 목록에서 다시 골라 주세요.')
    }
    return row
  }
  async function menu({ kind, page = 0, pick }) {
    const signal = session()
    if (kind === 'all' && pick === undefined) {
      const rows = await models()
      signal.throwIfAborted()
      return { rows, count: rows.length, stale: !!cache?.stale }
    }
    if (
      !['llm', 'image', 'video'].includes(kind) ||
      !Number.isSafeInteger(page) ||
      page < 0 ||
      page > 100
    ) {
      throw new Error('목록을 다시 열어 주세요.')
    }
    const items = (await models()).filter((item) => item.kind === kind)
    signal.throwIfAborted()
    const rows = items.slice(page * 4, page * 4 + 4)
    if (pick !== undefined && (kind === 'llm' || !rows.some((row) => row.id === pick))) {
      throw new Error('모델을 다시 골라 주세요.')
    }
    const visible = []
    for (let i = 0; i < rows.length; i += 2) {
      const entries = await Promise.all(
        rows.slice(i, i + 2).map(async (row) => {
          const prev = prices.get(row.id)
          const price =
            prev?.expires > Date.now()
              ? prev.price
              : await quote(kind, row.id, signal).catch(() => undefined)
          signal.throwIfAborted()
          if (price && price !== prev?.price) {
            prices.set(row.id, { price, expires: Date.now() + 60000 })
          }
          return { ...row, price }
        })
      )
      visible.push(...entries)
    }
    if (pick !== undefined) {
      if (!visible.some((entry) => entry.id === pick && entry.price && !entry.quoteOnly)) {
        throw new Error('값을 확인한 뒤 골라 주세요.')
      }
      selected.set(kind, pick)
    }
    return {
      rows: visible,
      count: items.length,
      selected: selected.get(kind) ?? items.find((item) => !item.quoteOnly)?.id
    }
  }
  return { menu, chosen, quote, bind, known, models }
}
