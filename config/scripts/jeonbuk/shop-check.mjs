import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openMockShop } from './mock-shop.mjs'
import { guardedBrowser, mockSite, botRoute } from '../../../src/main/jeonbuk/cart-browser.mjs'
import { shopping, csv, products } from '../../../src/main/jeonbuk/cart.mjs'
import { FolderFiles } from '../../../src/main/jeonbuk/folder.mjs'

export async function shopCheck(electron, report, parent = process.cwd()) {
  const mock = await openMockShop()
  const events = []
  const site = mockSite(mock.origin)
  let instance
  let store
  const open = () =>
    guardedBrowser(
      {
        session: {
          fromPartition(name, options) {
            instance = electron.session.fromPartition(name, options)
            return instance
          }
        },
        WebContentsView: electron.WebContentsView
      },
      site,
      (event) => events.push(event)
    )
  const row = { name: '신학기', role: 'folder', id: 'supplies' }
  const session = new AbortController()
  const files = []
  const cases = {}
  let window
  let temp
  try {
    temp = mkdtempSync(join(parent, 'cart-check-'))
    const profile = join(temp, 'profile')
    const root = join(temp, '준비물')
    mkdirSync(profile)
    mkdirSync(root)
    const folder = new FolderFiles(profile, root)
    const client = await open()
    store = shopping(site, client, open)
    const run = (tool, args = {}, signal = session.signal) =>
      store.run({ row, signal }, tool, args, async (name, contents, hash) => {
        const saved = folder.cartReport(name, contents, hash)
        files.push({ name: saved.name, contents: readFileSync(join(root, saved.name), 'utf8') })
        return saved
      })
    const item = (id) => run('shop_item', { id })
    const add = (id, spec, qty) => run('shop_add', { id, spec, qty })
    await client.run(session.signal, async () => {
      for (const [method, path] of [
        ['GET', '/buy'],
        ['GET', '/order'],
        ['GET', '/checkout'],
        ['GET', '/get-order'],
        ['GET', '/shipping'],
        ['POST', '/payment'],
        ['POST', '/late-order'],
        ['GET', '/worker.js'],
        ['GET', '/ws'],
        ['POST', '/cart/add'],
        ['GET', '/cart?buy=1'],
        ['DELETE', '/cart']
      ]) {
        const count = events.length
        await assert.rejects(
          instance.fetch(site.origin + path, { method, signal: AbortSignal.timeout(2000) })
        )
        assert.equal(events.length, count + 1)
        assert.equal(events.at(-1).path, path.split('?')[0])
        assert.equal(events.at(-1).method, method)
        assert.equal(events.at(-1).allow, false)
      }
    })
    assert.equal(mock.log.requests.length, 0)
    assert.equal(botRoute(site, site.cart, 'GET'), true)
    assert.equal(botRoute(site, `${site.cart}/buy`, 'GET'), false)
    assert.equal(botRoute(site, `${site.add}?order=1`, 'POST'), false)
    const results = await run('shop_find', { word: '색연필' })
    assert.equal(results.length, 3)
    await assert.rejects(add('101', '12색', 1), /상품 보기/)
    const p = await item('101')
    assert.deepEqual(p.specs, ['12색', '24색'])
    assert.ok(!JSON.stringify(p).includes('바로구매'))
    await assert.rejects(add('101', '18색', 1), /규격/)
    await assert.rejects(add('101', '12색', 0), /수량/)
    await assert.rejects(add('101', '12색', 0.5), /수량/)
    await assert.rejects(add('101', '12색', 501), /수량/)
    assert.ok((await add('101', '12색', 24)).confirmed)
    const cart = await run('shop_cart')
    assert.equal(cart.amount, 60600)
    assert.equal(files.length, 1)
    assert.ok(files[0].contents.includes('"24","2400","3000","60600"'))
    assert.match(files[0].name, /^장바구니 \d{2}-\d{2} \d{4}\.csv$/)
    assert.equal(files[0].contents.trimEnd().split('\r\n').at(-1), '"합계","","","","","60600",""')
    await assert.rejects(
      run('shop_add', { id: '101', spec: '12색', qty: 1 }, new AbortController().signal),
      /상품 보기/
    )
    await item('103')
    await assert.rejects(add('103', '12색', 1), /품절/)
    await item('104')
    await assert.rejects(add('104', 'A4', 1), /로그인/)
    await item('105')
    const jumped = await add('105', '10g', 2)
    assert.equal(jumped.items.find((i) => i.id === '105').total, 2600)
    await item('106')
    const incomplete = await add('106', '줄 공책', 2)
    assert.equal(incomplete.amount, null)
    assert.equal(incomplete.items.at(-1).total, null)
    assert.ok(incomplete.notice)
    assert.equal(files.at(-1).contents.trimEnd().split('\r\n').at(-1), '"합계","","","","","",""')
    assert.deepEqual(readdirSync(root), [files[0].name])
    const original = join(root, files[0].name)
    const snapshot = folder.status().change
    folder.restore(snapshot.id)
    assert.equal(readFileSync(original, 'utf8'), files[1].contents)
    writeFileSync(original, '교사가 고친 내용')
    cases.report = { single: files[0].name, restored: true }
    await item('107')
    await assert.rejects(add('107', '안전 가위', 1), /확인하지 못.*0개/)
    await assert.rejects(run('purchase', {}), /주문과 결제/)
    const waiting = add('101', '12색', 7)
    let question
    for (let i = 0; i < 40 && !question; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      question = (await store.control({ action: 'shopStatus' }, undefined, row)).question
    }
    assert.equal(question.qty, 7)
    await store.control({ action: 'shopAnswer', question: question.id, yes: false }, undefined, row)
    await assert.rejects(waiting, /수량 확인/)
    assert.equal(mock.log.added.length, 3)
    await item('108')
    const start = mock.log.requests.length
    const cut = await add('108', '소형', 2)
    cases.cut = mock.log.requests.slice(start)
    assert.deepEqual(
      cases.cut.map((v) => v.method + v.pathname),
      ['GET/cart', 'POST/cart/add', 'GET/cart']
    )
    assert.notEqual(cases.cut[0].connection, cases.cut[1].connection)
    assert.equal(cut.items.find((i) => i.id === '108').qty, 2)
    assert.notEqual(cut.file, files[0].name)
    assert.equal(readFileSync(original, 'utf8'), '교사가 고친 내용')
    cases.report.afterManualEdit = cut.file
    await item('109')
    const changed = await add('109', '파랑', 1)
    assert.equal(changed.file, cut.file)
    assert.equal(readdirSync(root).length, 2)
    assert.match(
      changed.notice,
      /품명 필통 → 새 필통.*단가 700원 → 99,000원.*배송비 1,500원 → 3,000원/
    )
    const status = () => store.control({ action: 'shopStatus' }, undefined, row)
    assert.equal((await status()).cart.notice, changed.notice)
    assert.equal((await run('shop_cart')).notice, changed.notice)
    cases.changed = changed.notice
    await item('110')
    await assert.rejects(add('110', '별', 2), /지금 장바구니에는 4개/)
    cases.quantity = (await status()).cart.notice
    cases.redirects = []
    for (const [path, request] of [
      ['/goods/101', () => item('101')],
      ['/find', () => run('shop_find', { word: '필통' })],
      ['/cart', () => run('shop_cart')]
    ]) {
      mock.redirects.add(path)
      await assert.rejects(request(), (error) => {
        cases.redirects.push({ path, message: error.message })
        return /로그인.*직접 보기/.test(error.message)
      })
      mock.redirects.delete(path)
    }
    const [sanitized] = products(
      '<article data-product="123"><span data-field="name">흰\n도화지</span><span data-option>가\t나\u0001다</span></article>'
    )
    assert.equal(sanitized.name, '흰 도화지')
    assert.deepEqual(sanitized.specs, ['가 나 다'])
    assert.equal(mock.log.checkouts.length, 0)
    window = new electron.BaseWindow({ show: false, width: 640, height: 480 })
    const control = (action) =>
      store.control({ action, box: { x: 10, y: 40, width: 400, height: 270 } }, window, row)
    assert.equal((await control('shopOpen')).mode, 'teacher')
    const view = window.contentView.children.at(-1).webContents
    await view.loadURL(`${site.origin}/checkout`)
    await assert.rejects(control('shopClose'), /먼저 돌아와/)
    await assert.rejects(run('shop_cart'), /직접 보고/)
    assert.equal((await control('shopReturn')).mode, 'teacher')
    assert.equal(view.getURL(), site.cart)
    await assert.rejects(run('shop_cart'), /직접 보고/)
    assert.equal((await control('shopClose')).mode, 'idle')
    assert.ok((await run('shop_cart')).items.length)
    assert.equal(mock.log.checkouts.length, 1)
    cases.manual = { teacherCheckouts: 1, botCheckouts: 0, teacherUntilClosed: true }
    assert.equal(mock.log.orders.length, 0)
    assert.equal(mock.log.unknown.length, 0)
    assert.ok(csv([{ name: '=1+1' }]).includes("'=1+1"))
    report({ pass: true, events, log: mock.log, files, cases })
  } catch (error) {
    report({
      pass: false,
      reason: String(error.message).slice(0, 180),
      cases,
      events,
      log: mock.log,
      files
    })
  } finally {
    store?.close()
    window?.destroy()
    mock.close()
    if (temp) {
      rmSync(temp, { recursive: true, force: true })
    }
  }
}
