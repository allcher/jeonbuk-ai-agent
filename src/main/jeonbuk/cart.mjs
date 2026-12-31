import { parse } from 'parse5'
import { randomUUID } from 'node:crypto'

const missing = '정보가 빠져 있습니다. 비어 있는 항목은 장바구니에서 확인해 주세요.'
const invalid = '상품 번호, 규격, 수량을 다시 확인해 주세요.'
const money = (text) => (/^\d{1,9}$/.test(text) ? Number(text) : null)
const clean = (text) => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
function shoppingError(error) {
  return /^[가-힣]/.test(error?.message)
    ? error
    : new Error('쇼핑몰에서 작업을 마치지 못했습니다. 직접 보기에서 장바구니를 확인해 주세요.')
}
function attr(node, name) {
  return node.attrs?.find((item) => item.name === name)?.value
}
function fields(node, key) {
  const result = []
  for (const child of node.childNodes ?? []) {
    if (attr(child, key) !== undefined) {
      result.push(child)
    } else if (child.tagName !== 'script' && child.tagName !== 'style') {
      result.push(...fields(child, key))
    }
  }
  return result
}
function plain(node) {
  return (
    node?.childNodes
      ?.filter((c) => c.nodeName === '#text')
      .map((c) => clean(c.value))
      .join('')
      .trim()
      .slice(0, 120) ?? ''
  )
}
function values(row) {
  const data = fields(row, 'data-field')
  const field = (key) => plain(data.find((n) => attr(n, 'data-field') === key))
  return { name: field('name'), price: money(field('price')), fee: money(field('fee')), field }
}
export function products(html) {
  return fields(parse(html.replaceAll('\0', ' ')), 'data-product').map((row) => {
    const { name, price, fee, field } = values(row)
    const id = attr(row, 'data-product')
    const specs = fields(row, 'data-option').map(plain)
    if (!/^[1-9]\d{0,5}$/.test(id) || !name || !specs.length) {
      throw new Error(invalid)
    }
    return { id, name, specs, price, fee, available: field('stock') === '판매 중' }
  })
}
function changes(item, seen) {
  if (!seen) {
    return []
  }
  const won = (value) => (value === null ? '미확인' : `${value.toLocaleString('ko-KR')}원`)
  const differences = []
  if (seen.name !== item.name) {
    differences.push(`품명 ${seen.name} → ${item.name || '미확인'}`)
  }
  if (seen.price !== item.price) {
    differences.push(`단가 ${won(seen.price)} → ${won(item.price)}`)
  }
  if (seen.fee !== item.fee) {
    differences.push(`배송비 ${won(seen.fee)} → ${won(item.fee)}`)
  }
  return differences.length
    ? [`${seen.name}의 상품 정보가 달라졌습니다. ${differences.join(', ')}. 직접 확인해 주세요.`]
    : []
}
export function basket(site, html, viewed) {
  const tables = fields(parse(html.replaceAll('\0', ' ')), 'data-list').filter(
    (n) => attr(n, 'data-list') === 'basket'
  )
  if (tables.length !== 1) {
    throw new Error('장바구니 화면을 읽지 못했습니다. 직접 확인해 주세요.')
  }
  const items = fields(tables[0], 'data-cart').map((row) => {
    const { name, price, fee, field } = values(row)
    const id = attr(row, 'data-cart')
    const qty = money(field('qty'))
    const spec = field('spec')
    const url = /^[1-9]\d{0,5}$/.test(id) ? site.item(id) : ''
    const value = price !== null && qty !== null && fee !== null ? price * qty + fee : null
    const total = Number.isSafeInteger(value) ? value : null
    return { id, name, spec, qty, price, fee, total, url }
  })
  const amount = cartTotal(items)
  const notices = items.flatMap((i) => changes(i, viewed?.get(i.id)))
  if (amount === null) {
    notices.push(missing)
  }
  return {
    items,
    amount,
    notice: notices.join(' ') || undefined
  }
}
function cartTotal(items) {
  if (items.some((i) => !i.name || !i.url || !i.spec || !Number.isSafeInteger(i.total))) {
    return null
  }
  const sum = items.reduce((s, i) => s + i.total, 0)
  return Number.isSafeInteger(sum) ? sum : null
}
export function csv(items) {
  const rows = [
    ['품명', '규격', '수량', '단가', '배송비', '합계', '주소'],
    ...items.map((i) => [i.name, i.spec, i.qty, i.price, i.fee, i.total, i.url]),
    ['합계', '', '', '', '', cartTotal(items), '']
  ]
  function field(value) {
    const raw = clean(String(value ?? ''))
    const text = /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw
    return `"${text.replaceAll('"', '""')}"`
  }
  return `\uFEFF${rows.map((row) => row.map(field).join(',')).join('\r\n')}\r\n`
}
function sameProduct(item, id, spec) {
  return item.id === id && item.spec === spec
}
function checkedQty(cart, id, spec) {
  const rows = cart.items.filter((row) => sameProduct(row, id, spec))
  if (rows.length > 1 || rows[0]?.qty === null) {
    throw new Error('장바구니 수량이 분명하지 않습니다. 직접 확인해 주세요.')
  }
  return rows[0]?.qty ?? 0
}
function reportName() {
  const now = new Date()
  const two = (n) => String(n).padStart(2, '0')
  return `장바구니 ${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}${two(now.getMinutes())}.csv`
}
export function shopping(site, first, openBrowser) {
  const shops = new Map()
  const seen = new WeakMap()
  let spare = first
  let manual
  let active
  let pending
  function entry(row) {
    if (!shops.has(row.id)) {
      shops.set(row.id, { matches: [], reports: new Map() })
    }
    return shops.get(row.id)
  }
  async function browser(row) {
    const state = entry(row)
    if (!state.browser) {
      state.browser = spare ?? (await openBrowser())
      spare = undefined
    }
    return state.browser
  }
  function ask(row, item, spec, qty, signal) {
    if (pending || signal.aborted) {
      return Promise.resolve(false)
    }
    return new Promise((resolve) => {
      const stop = () => finish(false)
      function finish(allow) {
        pending = undefined
        signal.removeEventListener('abort', stop)
        resolve(allow && !signal.aborted)
      }
      pending = {
        question: { id: randomUUID(), folder: row.name, name: item.name, spec, qty },
        finish
      }
      signal.addEventListener('abort', stop, { once: true })
    })
  }
  async function run(lease, tool, args, save) {
    const { row } = lease
    const signal = lease.requestSignal ?? lease.signal
    if (row.role !== 'folder') {
      throw new Error('장바구니는 자료를 남길 폴더봇에게 부탁해 주세요.')
    }
    if (manual) {
      throw new Error('선생님이 직접 보고 있습니다. 직접 보기를 끝내 주세요.')
    }
    if (active) {
      throw new Error('앞선 장바구니 작업이 끝나면 다시 요청해 주세요.')
    }
    active = row
    const state = entry(row)
    try {
      const client = await browser(row)
      if (!seen.has(lease.signal)) {
        seen.set(lease.signal, new Map())
      }
      const viewed = seen.get(lease.signal)
      return await client.run(signal, async (fetch) => {
        const read = async () => basket(site, await fetch(site.cart), viewed)
        switch (tool) {
          case 'shop_find': {
            if (
              typeof args.word !== 'string' ||
              !args.word.trim() ||
              args.word.length > 60 ||
              /[\p{Cc}]/u.test(args.word)
            ) {
              throw new Error('상품 이름은 1~60자로 넣어 주세요.')
            }
            state.matches = products(await fetch(site.find(args.word.trim())))
            return state.matches
          }
          case 'shop_item': {
            const { id } = args
            if (typeof id !== 'string' || !/^[1-9]\d{0,5}$/.test(id)) {
              throw new Error(invalid)
            }
            const [item] = products(await fetch(site.item(id)))
            if (item?.id !== id) {
              throw new Error(invalid)
            }
            viewed.set(id, item)
            return item
          }
          case 'shop_cart':
            state.cart = await read()
            return state.cart
          case 'shop_add': {
            const { id, spec, qty } = args
            const item = viewed.get(id)
            if (!item) {
              throw new Error('먼저 같은 대화에서 상품 보기를 해 주세요.')
            }
            if (!item.available) {
              throw new Error('품절입니다. 다른 상품을 골라 주세요.')
            }
            if (!item.specs.includes(spec) || !Number.isInteger(qty) || qty < 1 || qty > 500) {
              throw new Error(invalid)
            }
            const previous = checkedQty(await read(), id, spec)
            if (previous + qty > 30 && !(await ask(row, item, spec, qty, signal))) {
              throw new Error('선생님의 수량 확인이 없어 담지 않았습니다.')
            }
            signal.throwIfAborted()
            await fetch(site.add, new URLSearchParams({ id, spec, qty: String(qty) }).toString())
            const cart = await read()
            state.cart = cart
            const actual = checkedQty(cart, id, spec)
            if (actual !== previous + qty) {
              const warning = `요청한 수량이 반영된 것을 확인하지 못했습니다. 지금 장바구니에는 ${actual}개가 있습니다. 다시 담기 전에 직접 확인해 주세요.`
              cart.notice = [warning, cart.notice].filter(Boolean).join(' ')
              throw new Error(warning)
            }
            const key = lease.sessionId ?? signal
            const prior = state.reports.get(key)
            const name = prior?.name ?? reportName()
            try {
              const saved = await save(name, csv(cart.items), prior?.hash)
              const report = saved?.name ? saved : { name }
              state.reports.set(key, report)
              state.file = report.name
            } catch {
              state.file = undefined
              throw new Error(
                '담기는 확인했지만 표는 저장하지 못했습니다. 다시 담지 말고 폴더를 확인해 주세요.'
              )
            }
            return { ...cart, file: state.file, confirmed: true }
          }
          default:
            throw new Error(
              '장바구니 담기까지만 가능합니다. 주문과 결제는 선생님이 직접 해 주세요.'
            )
        }
      })
    } catch (error) {
      throw shoppingError(error)
    } finally {
      active = undefined
    }
  }
  async function control(input, window, row) {
    if (input.action === 'shopAnswer') {
      if (!pending || pending.question.id !== input.question) {
        throw new Error('수량 확인 시간이 끝났습니다.')
      }
      pending.finish(input.yes === true)
    }
    if (input.action === 'shopOpen') {
      if (active || manual || row?.role !== 'folder') {
        throw new Error('작업을 마친 폴더봇을 선택해 주세요.')
      }
      manual = row
      try {
        await (await browser(row)).manual(window, input.box)
      } catch (error) {
        manual = undefined
        throw shoppingError(error)
      }
    }
    if (input.action === 'shopClose' || input.action === 'shopReturn') {
      if (!manual) {
        throw new Error('직접 보기 화면을 확인해 주세요.')
      }
      const client = shops.get(manual.id)?.browser
      if (!client) {
        throw new Error('직접 보기를 준비하고 있습니다. 잠시 기다려 주세요.')
      }
      try {
        if (input.action === 'shopReturn') {
          await client.returnToCart()
        } else {
          client.back()
          manual = undefined
        }
      } catch (error) {
        throw shoppingError(error)
      }
    }
    const state = shops.get(row?.id)
    return {
      mode: manual ? 'teacher' : active ? 'bot' : 'idle',
      name: (manual ?? active)?.name,
      question: pending?.question,
      matches: state?.matches ?? [],
      cart: state?.cart,
      file: state?.file
    }
  }
  function remove(row) {
    if (manual?.id === row.id) {
      manual = undefined
    }
    shops.get(row.id)?.browser?.close()
    shops.delete(row.id)
  }
  function close() {
    pending?.finish(false)
    for (const { browser } of shops.values()) {
      browser?.close()
    }
    spare?.close()
  }
  return { run, control, remove, close }
}
