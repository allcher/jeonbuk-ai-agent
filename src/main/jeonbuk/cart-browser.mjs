import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

const stopped = '쇼핑 보호 장치가 작동하지 않습니다. 장바구니 사용을 중단했습니다.'
const redirected =
  '쇼핑몰이 다른 화면으로 이동하려고 해 중단했습니다. 로그인이 풀렸을 수 있으니 직접 보기에서 확인해 주세요.'
function networkError(error) {
  if (/redirect/i.test(error?.message)) {
    return new Error(redirected)
  }
  return new Error(
    '쇼핑몰에 연결하지 못했습니다. 연결 상태와 장바구니를 직접 보기에서 확인해 주세요.'
  )
}
export function mockSite(origin) {
  const url = new URL(origin)
  if (
    url.origin !== origin ||
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port
  ) {
    throw new Error(stopped)
  }
  return {
    origin,
    find: (word) => `${origin}/find?${new URLSearchParams({ q: word })}`,
    item: (id) => `${origin}/goods/${id}`,
    cart: `${origin}/cart`,
    add: `${origin}/cart/add`
  }
}
export function botRoute(site, url, method) {
  if (method === 'POST') {
    return url === site.add
  }
  if (method !== 'GET') {
    return false
  }
  const parsed = new URL(url)
  if (parsed.origin !== site.origin) {
    return false
  }
  if (url === site.cart) {
    return true
  }
  if (/^\/goods\/[1-9]\d{0,5}$/.test(parsed.pathname)) {
    return url === site.origin + parsed.pathname
  }
  const word = parsed.searchParams.get('q')
  return !!word && word.length <= 60 && url === site.find(word)
}

// A bot gets only the static responses of this session. No page scripts, frames or workers run.
export async function guardedBrowser(electron, site, observe = () => {}) {
  const session = electron.session.fromPartition(`jbai-cart-${randomUUID()}`, { cache: false })
  await session.setProxy({ mode: 'direct' })
  let mode = 'idle'
  let grant
  let hand
  let owner
  let fit
  let armed = false
  let checked = false
  const probe = `${site.origin}/check-block`
  const before = (details, done) => {
    const { method, url, resourceType, webContentsId } = details
    let allow = false
    try {
      if (mode === 'teacher' && hand && webContentsId === hand.webContents.id) {
        allow = new URL(url).origin === site.origin
      } else if (
        mode === 'bot' &&
        grant &&
        grant.url === url &&
        grant.method === method &&
        !webContentsId &&
        ['other', 'xhr'].includes(resourceType) &&
        botRoute(site, url, method)
      ) {
        grant.used = true
        allow = true
        grant = undefined
      }
    } catch {
      allow = false
    }
    if (!allow && url === probe && method === 'GET') {
      checked = true
    }
    done({ cancel: !allow })
    observe({ method, resourceType, allow, path: new URL(url).pathname })
  }
  session.webRequest.onBeforeRequest(before)
  session.setPermissionRequestHandler((_w, _permission, answer) => answer(false))
  session.setPermissionCheckHandler(() => false)
  session.on('will-download', (event) => event.preventDefault())
  try {
    await session.fetch(probe, { signal: AbortSignal.timeout(8000) })
  } catch (error) {
    armed = checked
    if (!checked) {
      observe({ stage: 'check', reason: error.name, code: error.code })
    }
  }
  if (!armed) {
    throw new Error(stopped)
  }
  async function fetch(url, signal, body) {
    const method = body === undefined ? 'GET' : 'POST'
    if (!armed || mode !== 'bot' || grant || !botRoute(site, url, method)) {
      throw new Error(stopped)
    }
    if (method === 'POST') {
      // Chromium may replay a POST if a reused connection drops before the first response byte.
      await session.closeAllConnections().catch((error) => {
        throw networkError(error)
      })
      if (!armed || mode !== 'bot' || signal.aborted) {
        throw new Error(stopped)
      }
    }
    const permit = { url, method, used: false }
    grant = permit
    try {
      const response = await session
        .fetch(url, {
          method,
          credentials: 'include',
          redirect: 'manual',
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          ...(body === undefined
            ? {}
            : { body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
        })
        .catch((error) => {
          // 담기 응답이 끊겨도 다시 보내지 않고 장바구니에서만 확인한다.
          if (method === 'POST' && permit.used && !signal.aborted) {
            return null
          }
          throw networkError(error)
        })
      if (!permit.used) {
        armed = false
        throw new Error(stopped)
      }
      if (!response) {
        return null
      }
      if (response.status === 401) {
        throw new Error('로그인이 필요합니다. 선생님이 직접 로그인한 뒤 다시 요청해 주세요.')
      }
      if (response.status === 409) {
        throw new Error('품절입니다. 다른 상품을 골라 주세요.')
      }
      if (response.status === 0 || (response.status >= 300 && response.status < 400)) {
        if (method === 'GET') {
          throw new Error(redirected)
        }
        return null
      }
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html')) {
        throw new Error('상품 정보를 확인할 수 없습니다. 장바구니를 확인해 주세요.')
      }
      return await response.text().catch((error) => {
        throw networkError(error)
      })
    } finally {
      grant = undefined
    }
  }
  function release() {
    if (hand) {
      const view = hand
      hand = undefined
      if (!owner.isDestroyed()) {
        owner.off('resize', fit)
        owner.contentView.removeChildView(view)
      }
      if (!view.webContents.isDestroyed()) {
        view.webContents.close()
      }
    }
    mode = 'idle'
  }
  async function loadCart(contents) {
    await contents.loadURL(site.cart)
    if (contents.isLoadingMainFrame()) {
      await once(contents, 'did-stop-loading', { signal: AbortSignal.timeout(8000) })
    }
  }
  return {
    get mode() {
      return mode
    },
    async run(signal, task) {
      signal.throwIfAborted()
      if (mode === 'teacher') {
        throw new Error('선생님이 직접 보고 있습니다. 장바구니로 돌아가 직접 보기를 끝내 주세요.')
      }
      if (mode !== 'idle') {
        throw new Error('봇이 장바구니를 확인하고 있습니다. 잠시 기다려 주세요.')
      }
      mode = 'bot'
      try {
        return await task((url, body) => fetch(url, signal, body))
      } finally {
        mode = 'idle'
      }
    },
    async manual(window, box) {
      if (mode !== 'idle' || !window || window.isDestroyed()) {
        throw new Error('봇의 작업이 끝나면 직접 보기로 바꿔 주세요.')
      }
      const { x, y, width, height } = box
      const [w, h] = window.getContentSize()
      if (
        ![x, y, width, height].every(Number.isInteger) ||
        x < 0 ||
        y < 30 ||
        width < 100 ||
        height < 100 ||
        x + 100 > w ||
        y + 200 > h
      ) {
        throw new Error('창 크기를 확인해 주세요.')
      }
      const view = new electron.WebContentsView({
        webPreferences: {
          session,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          javascript: false
        }
      })
      owner = window
      hand = view
      mode = 'teacher'
      try {
        view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
        owner.contentView.addChildView(view)
        fit = () => {
          const [right, bottom] = owner.getContentSize()
          view.setBounds({
            x,
            y,
            width: Math.max(0, Math.min(width, right - x)),
            height: Math.max(0, Math.min(height, bottom - y - 100))
          })
        }
        owner.on('resize', fit)
        fit()
        await loadCart(view.webContents)
      } catch (error) {
        release()
        throw networkError(error)
      }
    },
    async returnToCart() {
      if (!hand || mode !== 'teacher') {
        throw new Error('직접 보기 화면을 확인해 주세요.')
      }
      try {
        await loadCart(hand.webContents)
      } catch (error) {
        throw networkError(error)
      }
      if (hand?.webContents.getURL() !== site.cart) {
        throw new Error(redirected)
      }
    },
    back() {
      if (
        !hand ||
        mode !== 'teacher' ||
        hand.webContents.isLoadingMainFrame() ||
        hand.webContents.getURL() !== site.cart
      ) {
        throw new Error('선생님이 보고 있는 화면입니다. 장바구니로 먼저 돌아와 주세요.')
      }
      release()
    },
    close() {
      armed = false
      release()
      void session.clearStorageData()
    }
  }
}
