import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const frequent = [
  'claude-haiku-5-5',
  'claude-sonnet-5-6',
  'claude-opus-5-6',
  'gpt-6-luna',
  'gemini-3.8-flash',
  'solar-pro4'
]
const companies = [
  [/^claude-/i, 'Anthropic'],
  [/^gpt-/i, 'OpenAI'],
  [/^(?:gemini-|google\/)/i, 'Google'],
  [/^solar-/i, 'Upstage'],
  [/^grok-/i, 'xAI'],
  [/^glm-/i, 'Z.ai'],
  [/^qwen/i, 'Alibaba'],
  [/^kimi-/i, 'Moonshot AI'],
  [/^muse-/i, 'Meta'],
  [/^sonar-/i, 'Perplexity'],
  [/^deepseek-/i, 'DeepSeek']
]
// The gateway's transition list also covers cards that do not yet have a shutdown date.
const retiring =
  /^(?:claude-(?:opus-4-[678]|sonnet-4-6|haiku-4-5-20251001)|gpt-5\.(?:6-(?:sol|terra|luna)|1|2(?:-pro)?|4(?:-mini|-nano|-pro)?)|gemini-(?:4-argon|3\.[567]-flash|3\.1-flash-lite)|solar-pro3|google\/gemma-3-27b-it)$/
const filesWithMedium = new Set([
  'gpt-6-luna',
  'gemini-3.8-flash',
  'grok-4-1-fast',
  'muse-spark-1.3',
  'qwen4-max',
  'kimi-k3.1-pro'
])
const tested = new Set([
  ...filesWithMedium,
  'google/gemma-4-31B-it',
  'gemini-3.5-flash-lite',
  'gpt-6.1-terra',
  'glm-5.2',
  'grok-4.7',
  'grok-4.6',
  'grok-4.5',
  'sonar-reasoning-pro',
  'gpt-6.2-sol',
  'gpt-6.1-sol',
  'gpt-6-sol',
  'gemini-3.1-pro-preview',
  'glm-5.3-flash',
  'claude-haiku-5-5',
  'claude-sonnet-5-5',
  'claude-sonnet-5-6',
  'claude-opus-5-6'
])
const chatOnlyIds = new Set(['solar-pro4', 'sonar-pro', 'claude-sonnet-5'])
export const providerOf = (id) => (id.startsWith('claude-') ? 'jbai' : 'jbai-chat')
export function displayModel(id) {
  const name = id
    .replace(/^claude-(\w+)-(\d+)-(\d+)(?:-\d+)?$/, '$1 $2.$3')
    .replace(/^claude-/, '')
    .replace(/^google\//, '')
  return name
    .split('-')
    .map((x) =>
      /^(?:gpt|glm|ai)$/i.test(x) ? x.toUpperCase() : x.charAt(0).toUpperCase() + x.slice(1)
    )
    .join(' ')
}

export function modelInfo(row) {
  const { id } = row
  const company =
    companies.find(([pattern]) => pattern.test(id))?.[1] ??
    (/^[\w .-]{1,48}$/.test(row.owned_by ?? '') ? row.owned_by : '기타')
  const closing = Boolean(row.shutdown_at || row.deprecated === true || retiring.test(id))
  const chatOnly = row.supports_tools === false || chatOnlyIds.has(id)
  const status = chatOnly ? '대화만' : tested.has(id) ? '파일 작업 됨' : '아직 안 써 봄'
  const rank = frequent.indexOf(id)
  const group = closing ? '곧 끝남' : rank !== -1 ? '자주 쓰는 것' : company
  return {
    company,
    group,
    rank: rank !== -1 ? rank : 99,
    status,
    effortSupported:
      providerOf(id) === 'jbai-chat' &&
      id !== 'glm-5.3-flash' &&
      (row.supports_effort === true || filesWithMedium.has(id) || id === 'solar-pro4')
  }
}

function toRow(raw) {
  const { id, type } = raw ?? {}
  if (
    !['llm', 'image', 'video'].includes(type) ||
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9][\w.:-]*(?:\/[\w][\w.:-]*)*$/.test(id) ||
    id.length > 128
  ) {
    return
  }
  const row = { id, type }
  if (type === 'llm') {
    if (typeof raw.owned_by === 'string' && /^[\w .-]{1,48}$/.test(raw.owned_by)) {
      row.owned_by = raw.owned_by
    }
    if (raw.shutdown_at || raw.deprecated === true) {
      row.deprecated = true
    }
    if (raw.supports_tools === false || raw.capabilities?.tools === false) {
      row.supports_tools = false
    }
    if (
      raw.supports_effort === true ||
      raw.capabilities?.reasoning_effort === true ||
      (Array.isArray(raw.supported_parameters) &&
        raw.supported_parameters.includes('reasoning_effort'))
    ) {
      row.supports_effort = true
    }
    const rate = raw.pricing
    if (Number(rate?.per_tokens) === 1000000) {
      row.pricing = { per_tokens: 1000000 }
      for (const key of ['input', 'output', 'cache_read', 'cache_write']) {
        const value = rate[key]
        if (
          value !== null &&
          value !== undefined &&
          value !== '' &&
          Number.isFinite(Number(value)) &&
          Number(value) >= 0
        ) {
          row.pricing[key] = Number(value)
        }
      }
    }
  }
  return row
}

export function cleanCatalog(data) {
  if (!Array.isArray(data)) {
    throw new Error('모델 목록을 다시 받아 주세요.')
  }
  const ids = new Set()
  const rows = []
  for (const item of data) {
    const row = toRow(item)
    if (!row || ids.has(row.id)) {
      continue
    }
    ids.add(row.id)
    rows.push(row)
  }
  if (!rows.length) {
    throw new Error('사용할 모델이 없습니다.')
  }
  return rows
}

export function modelCache(profile) {
  const path = join(profile, 'school-models.json')
  return {
    load() {
      try {
        return cleanCatalog(JSON.parse(readFileSync(path, 'utf8')))
      } catch {
        return []
      }
    },
    save(rows) {
      const temp = `${path}.${randomUUID()}`
      try {
        writeFileSync(temp, JSON.stringify(rows), { flag: 'wx', mode: 0o600 })
        renameSync(temp, path)
      } catch {
        if (existsSync(temp)) {
          try {
            unlinkSync(temp)
          } catch {
            /* Keep the previous cache. */
          }
        }
      }
    }
  }
}
