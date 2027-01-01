import { randomUUID } from 'node:crypto'

export class EngineTickets {
  #live = new Map()
  #prompts = new Map()
  constructor(catalog, sessionBot, nativeBot) {
    this.catalog = catalog
    this.sessionBot = sessionBot
    this.nativeBot = nativeBot
  }
  person(sessionId, text) {
    if (!this.nativeBot) {
      const row = this.row(sessionId)
      if (row?.role === 'folder') this.catalog.noteContact(row.botId, 'teacher')
      if (row?.role !== 'assistant' || !/\bastra\b|아스트라/iu.test(text)) {
        this.#prompts.delete(sessionId)
        return
      }
    }
    this.#prompts.delete(sessionId)
    if (text && (!this.nativeBot || text.length <= 2000)) {
      this.#prompts.set(sessionId, text.trim())
      if (this.#prompts.size > 32) {
        this.#prompts.delete(this.#prompts.keys().next().value)
      }
    }
  }
  // Mail and tool results may also appear as user messages. Only match a freshly admitted teacher request.
  requestedAstra(sessionId, messages) {
    const prompt = this.#prompts.get(sessionId)
    this.#prompts.delete(sessionId)
    const last = messages.at(-1)
    if (!prompt || last?.role !== 'user') return false
    const text =
      typeof last.content === 'string'
        ? last.content
        : last.content
            .filter((p) => p.type === 'text')
            .map((p) => p.text)
            .join('\n')
    return text.includes(prompt)
  }
  row(sessionId) {
    const botId = this.sessionBot(sessionId)
    if (!this.nativeBot) {
      return botId && this.catalog.byBot(botId)
    }
    const bot = botId && this.nativeBot(botId)
    if (botId && bot?.agent !== 'opencode') {
      return undefined
    }
    const id = botId || `chat-${sessionId}`
    return { id, botId: id, name: bot?.name || '대화', role: 'orca' }
  }
  issue(sessionId, workspace) {
    const row = this.row(sessionId)
    if (!row) {
      throw new Error('폴더에 연결된 봇이나 만능봇의 대화에서 시작해 주세요.')
    }
    const ticket = randomUUID()
    const lease = {
      sessionId,
      workspace,
      botId: row.botId,
      id: row.id,
      active: false,
      abort: new AbortController()
    }
    this.#live.set(ticket, lease)
    lease.timer = setTimeout(() => this.revoke(ticket), 120000)
    lease.timer.unref()
    return ticket
  }
  started(ticket, engine) {
    const lease = this.#live.get(ticket)
    if (!lease || lease.active) {
      throw new Error('봇을 새로 열어 주세요.')
    }
    clearTimeout(lease.timer)
    lease.active = true
    lease.engine = engine
    engine.onExit(() => this.revoke(ticket))
    if (engine.exitStatus) {
      this.revoke(ticket)
    }
  }
  require(ticket) {
    const lease = this.#live.get(ticket)
    const row = lease && this.row(lease.sessionId)
    if (!lease?.active || !row || row.id !== lease.id || lease.botId !== row.botId) {
      this.revoke(ticket)
      throw new Error('대화가 종료되었거나 폴더가 빠졌습니다. 목록에서 봇을 다시 열어 주세요.')
    }
    return {
      row,
      sessionId: lease.sessionId,
      person: this.#prompts.get(lease.sessionId),
      signal: lease.abort.signal,
      workspace: lease.workspace
    }
  }
  mark(ticket, turn) {
    const lease = this.#live.get(ticket)
    if (lease?.active) {
      lease.turn = turn
    }
  }
  commands(ticket) {
    this.require(ticket)
    return this.#live.get(ticket).engine?.schoolCommands
  }
  busy(botId) {
    return [...this.#live.values()].some((lease) => lease.botId === botId && lease.turn)
  }
  revoke(ticket) {
    const lease = this.#live.get(ticket)
    if (lease) {
      clearTimeout(lease.timer)
      this.#live.delete(ticket)
      this.#prompts.delete(lease.sessionId)
      lease.abort.abort()
    }
  }
  remove(botId) {
    for (const [ticket, lease] of this.#live) {
      if (lease.botId === botId) {
        this.revoke(ticket)
      }
    }
  }
  close() {
    for (const ticket of this.#live.keys()) {
      this.revoke(ticket)
    }
  }
  async stopEngines() {
    const engines = new Set([...this.#live.values()].map((lease) => lease.engine).filter(Boolean))
    this.close()
    await Promise.allSettled([...engines].map(async (engine) => engine.close?.()))
  }
}
