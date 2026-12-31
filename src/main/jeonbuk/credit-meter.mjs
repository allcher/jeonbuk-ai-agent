// 2026-12-31 local usage reconciliation. Never quote these estimates as a model price.
const measured = new Map([
  ['claude-haiku-5-5', [100, 10]],
  ['claude-sonnet-5-5', [2000, 100]],
  ['claude-sonnet-5-6', [2000, 100]],
  ['claude-opus-5-6', [4000, 200]]
])
export function creditNumber(value) {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) {
    value = Number(value)
  }
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function estimate(model, counts) {
  const rates = measured.get(model)
  if (!rates || !Object.keys(counts).length) {
    return
  }
  const {
    input_tokens = 0,
    output_tokens = 0,
    cache_creation_input_tokens = 0,
    cache_read_input_tokens = 0
  } = counts
  return (
    (rates[0] * (input_tokens + 5 * output_tokens + 1.25 * cache_creation_input_tokens) +
      rates[1] * cache_read_input_tokens) /
    1e6
  )
}

export function creditMeter(publish, refresh) {
  let turn
  let opening
  let reconciled
  let last
  let failed = false
  let generation = 0
  let requests = new Set()
  let refreshing = false
  let dirty = false
  let timer

  function emit() {
    const totals = new Map()
    let active = 0
    for (const item of requests) {
      const entry = totals.get(item.id) ?? {
        id: item.id,
        name: item.name,
        amount: 0,
        estimated: false,
        unknown: false
      }
      if (!item.done) {
        active++
      }
      if (item.amount === undefined) {
        entry.unknown = true
      } else {
        entry.amount += item.amount
        entry.estimated ||= item.estimated
      }
      totals.set(item.id, entry)
    }
    // A single bot's unbilled chat stream can use the account delta as an estimate.
    if (!active && totals.size === 1 && opening !== undefined && reconciled !== undefined) {
      const [total] = totals.values()
      const difference = opening - reconciled
      if (
        difference > 0 &&
        !total.unknown &&
        [...requests].some((r) => r.unbilled && r.estimated)
      ) {
        total.amount = Number(difference.toFixed(4))
        total.estimated = true
      }
    }
    publish({ last, failed, active, bots: [...totals.values()] })
  }
  function balance(state) {
    if (state.status === 'ready' || state.status === 'empty') {
      last = { remaining: state.remaining ?? 0, at: Date.now() }
      failed = false
    } else {
      failed = true
    }
    emit()
  }
  function reset() {
    generation++
    requests.clear()
    opening = undefined
    reconciled = undefined
    turn = undefined
    last = undefined
    failed = false
    dirty = false
    clearTimeout(timer)
    emit()
  }
  async function reconcile(recheck = true) {
    dirty = true
    if (refreshing) {
      return
    }
    refreshing = true
    try {
      while (dirty) {
        dirty = false
        clearTimeout(timer)
        const before = last
        const session = generation
        const inFlight = requests
        const count = requests.size
        await refresh()
        if (
          session === generation &&
          inFlight === requests &&
          count === requests.size &&
          !failed &&
          last &&
          last !== before &&
          ![...requests].some((r) => !r.done)
        ) {
          reconciled = last.remaining
          emit()
        }
        // Some postings reach the balance endpoint after the final response.
        if (
          session === generation &&
          recheck &&
          !failed &&
          before &&
          last?.remaining === before.remaining &&
          [...requests].some((item) => item.done && item.amount > 0)
        ) {
          timer = setTimeout(() => void reconcile(false), 2000)
          timer.unref()
        }
      }
    } finally {
      refreshing = false
    }
  }
  function start(row, model, round, rates) {
    if (turn !== round) {
      requests = new Set([...requests].filter((item) => !item.done))
      opening = requests.size || failed ? undefined : last?.remaining
      turn = round
    }
    reconciled = undefined
    const item = { id: row.botId, name: row.name, done: false, estimated: true, amount: undefined }
    requests.add(item)
    emit()
    const counts = {}
    let pending = ''
    const decoder = new TextDecoder()
    function event(line) {
      if (!requests.has(item) || (!line.includes('"usage"') && !line.includes('"billing"'))) {
        return
      }
      let data
      try {
        data = JSON.parse(line.replace(/^data:\s*/, ''))
      } catch {
        return
      }
      if (
        !data ||
        (data.type && !['message', 'message_start', 'message_delta'].includes(data.type))
      ) {
        return
      }
      const billed = creditNumber(data.billing?.deducted_credit)
      if (billed !== undefined) {
        item.amount = billed
        item.estimated = false
      } else if (item.estimated) {
        const usage = data.message?.usage ?? data.usage
        if (
          rates &&
          Number.isSafeInteger(usage?.prompt_tokens) &&
          usage.prompt_tokens >= 0 &&
          Number.isSafeInteger(usage.completion_tokens) &&
          usage.completion_tokens >= 0
        ) {
          const cached = Math.min(
            usage.prompt_tokens,
            creditNumber(usage.prompt_tokens_details?.cached_tokens) ?? 0
          )
          item.unbilled = true
          item.amount =
            ((usage.prompt_tokens - cached) * rates.input +
              cached * (rates.cache ?? rates.input) +
              usage.completion_tokens * rates.output) /
            1000
          emit()
          return
        }
        for (const key of [
          'input_tokens',
          'output_tokens',
          'cache_creation_input_tokens',
          'cache_read_input_tokens'
        ]) {
          const n = usage?.[key]
          if (Number.isSafeInteger(n) && n >= 0) {
            counts[key] = Math.max(counts[key] ?? 0, n)
          }
        }
        item.amount = estimate(model, counts) ?? item.amount
      }
      emit()
    }
    return {
      write(bytes) {
        const lines = (pending + decoder.decode(bytes, { stream: true })).split(/\r?\n/)
        pending = lines.pop()
        if (pending.length > 4 * 1024 * 1024) {
          pending = ''
        }
        for (const line of lines) {
          event(line)
        }
      },
      finish(billed) {
        if (item.done || !requests.has(item)) {
          return
        }
        event(pending + decoder.decode())
        if (creditNumber(billed) !== undefined) {
          item.amount = creditNumber(billed)
          item.estimated = false
        }
        item.done = true
        emit()
        void reconcile()
      }
    }
  }
  return { start, reset, balance }
}
