import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { ToolRequest, ToolView } from '#shared/jeonbuk-tools'
import { writeFileAtomically } from '../../filesystem/atomic-file-publication'
import {
  describe,
  externalTool,
  malformed,
  suiteName,
  ToolProblem,
  unavailable,
  type Entry
} from './protocol'
import { callGateway, discoverGateway, gatewayEntry, listGateway, type Gateway } from './gateway'
import type { SchoolLink, SchoolProgram } from './school-program'
import { schoolEntries } from './school-data'

const savedEntry = externalTool.extend({
  source: z.enum(['gateway', 'school']),
  suite: suiteName,
  id: z.string()
})
const saved = z.object({
  enabled: z.boolean(),
  school: z.object({ directory: z.string(), entries: z.array(externalTool).max(3) }).optional(),
  choices: z.array(z.object({ row: z.string(), entries: z.array(savedEntry).max(100) }))
})

export class ToolChoices {
  private file: string
  private enabled = false
  private school?: SchoolLink
  private choices = new Map<string, Entry[]>()
  private available = new Map<string, Entry[]>()
  private suites: ToolView['suites'] = []
  private warning?: string
  private changes = new AbortController()

  constructor(
    profile: string,
    private readonly gateway: Gateway,
    private readonly changed: () => void,
    private readonly program?: SchoolProgram
  ) {
    this.file = join(profile, 'school-tool-choices.json')
    if (!existsSync(this.file)) {
      return
    }
    try {
      const data = saved.parse(JSON.parse(readFileSync(this.file, 'utf8')))
      if (!data.enabled) {
        return
      }
      if (data.school && program) {
        this.school = {
          directory: data.school.directory,
          entries: schoolEntries(data.school.entries)
        }
      }
      for (const { row, entries } of data.choices) {
        this.choices.set(
          row,
          entries.map((entry) => {
            const stored =
              entry.source === 'gateway'
                ? gatewayEntry(entry.suite, entry)
                : this.school?.entries.find((t) => t.name === entry.name)
            if (!stored || stored.id !== entry.id) {
              throw new ToolProblem(malformed)
            }
            return stored
          })
        )
      }
      this.enabled = data.enabled
    } catch {
      this.choices.clear()
      this.school = undefined
      this.warning = '도구 설정을 읽지 못해 연결을 껐습니다. 쓸 도구를 다시 골라 주세요.'
    }
  }

  forRow(row: string): Entry[] {
    return this.enabled ? (this.choices.get(row) ?? []) : []
  }

  call(tool: Entry, args: Record<string, unknown>, signal: AbortSignal) {
    if (tool.source === 'gateway') {
      return callGateway(this.gateway, tool, args, signal)
    }
    if (!this.school || !this.program) {
      throw new ToolProblem(unavailable)
    }
    return this.program.call(this.school, tool, args, signal)
  }

  private options() {
    return [...(this.school?.entries ?? []), ...[...this.available.values()].flat()]
  }

  private save(
    enabled: boolean,
    choices: Map<string, Entry[]>,
    link: SchoolLink | null = this.school ?? null
  ) {
    const school = enabled && link ? link : undefined
    const data = {
      enabled,
      school,
      choices: [...choices].map(([row, entries]) => ({ row, entries }))
    }
    try {
      writeFileAtomically(this.file, JSON.stringify(data), { mode: 0o600 })
    } catch {
      throw new ToolProblem('설정을 저장하지 못해 도구 연결을 바꾸지 않았습니다.')
    }
    this.enabled = enabled
    this.school = school
    this.choices = choices
    this.warning = undefined
    if (!enabled) {
      this.changes.abort()
      this.changes = new AbortController()
      this.suites = []
      this.available.clear()
    }
    this.changed()
  }

  async handle(input: ToolRequest, row?: string): Promise<ToolView> {
    if (input.action === 'power' && typeof input.enabled === 'boolean') {
      if (this.enabled !== input.enabled) {
        this.save(input.enabled, new Map())
      }
    } else if (input.action !== 'status') {
      if (!this.enabled || !row) {
        throw new ToolProblem(unavailable)
      }
      const signal = AbortSignal.any([AbortSignal.timeout(12000), this.changes.signal])
      if (input.action === 'school') {
        if (this.school || !this.program) {
          throw new ToolProblem(unavailable)
        }
        const active = this.changes.signal
        const link = await this.program.choose(active)
        active.throwIfAborted()
        if (link && !this.school) {
          this.save(true, this.choices, link)
        }
      } else if (input.action === 'disconnectSchool') {
        const next = new Map<string, Entry[]>()
        for (const [key, entries] of this.choices) {
          const keep = entries.filter((t) => t.source !== 'school')
          if (keep.length) {
            next.set(key, keep)
          }
        }
        this.save(true, next, null)
      } else if (input.action === 'discover') {
        const suites = await discoverGateway(this.gateway, signal)
        signal.throwIfAborted()
        this.suites = suites
        this.available.clear()
      } else if (input.action === 'list') {
        if (!this.suites.some((s) => s.id === input.suite)) {
          throw new ToolProblem(unavailable)
        }
        const entries = await listGateway(this.gateway, input.suite, signal)
        signal.throwIfAborted()
        if (!this.suites.some((s) => s.id === input.suite)) {
          throw new ToolProblem(unavailable)
        }
        this.available.set(input.suite, entries)
      } else if (input.action === 'select' && typeof input.enabled === 'boolean') {
        const known = this.forRow(row).filter((t) => t.id !== input.id)
        if (input.enabled) {
          const tool = this.options().find((t) => t.id === input.id)
          if (!tool || known.length >= 100) {
            throw new ToolProblem(unavailable)
          }
          known.push(tool)
        }
        const next = new Map(this.choices)
        if (known.length) {
          next.set(row, known)
        } else {
          next.delete(row)
        }
        this.save(true, next)
      } else {
        throw new ToolProblem(unavailable)
      }
    }
    return {
      enabled: this.enabled,
      schoolReady: !!this.school,
      suites: this.suites,
      available: this.options().map(describe),
      selected: row ? this.forRow(row).map(describe) : [],
      warning: this.warning
    }
  }
}
