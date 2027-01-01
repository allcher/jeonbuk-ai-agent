import type { NativeChatBlock, NativeChatMessage } from '#shared/native-chat/native-chat-types'
import type {
  NativeChatTranscriptSlot,
  NativeChatMessageSlot
} from '@/components/native-chat/conversation/slots/native-chat-transcript-slots'
import scenes from '../../../shared/jeonbuk-scenes.json'
import { jeonbukUI } from './mode'

export type HwpxEdit = {
  undoId: string
  name: string
  before: string
  after: string
  inTable?: boolean
  header?: boolean
  notice?: string
  changedCount?: number
  unchangedCount?: number
  changedLocations?: string[]
  unchangedLocations?: string[]
}

function validLocations(count: unknown, locations: unknown): boolean {
  return (
    (count === undefined && locations === undefined) ||
    (typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count >= 0 &&
      Array.isArray(locations) &&
      locations.length <= count &&
      locations.every((s) => typeof s === 'string'))
  )
}

/** What one card adds to its row, gap included; the row is measured once drawn. */
export const HWPX_EDIT_CARD_PX = 160

function changedFile(output: string): HwpxEdit | undefined {
  if (output.length > 32000 || !output.includes('hwpx-edit')) {
    return
  }
  try {
    const result = JSON.parse(output)
    if (
      result?.kind === 'hwpx-edit' &&
      result.status === 'changed' &&
      typeof result.name === 'string' &&
      typeof result.before === 'string' &&
      typeof result.after === 'string' &&
      typeof result.undoId === 'string' &&
      /^hwpx:[0-9a-f-]{36}$/.test(result.undoId) &&
      validLocations(result.changedCount, result.changedLocations) &&
      validLocations(result.unchangedCount, result.unchangedLocations) &&
      (result.notice === undefined || typeof result.notice === 'string')
    ) {
      return result
    }
  } catch {
    // An incomplete tool result is not actionable.
  }
  return undefined
}

const blockEdits = new WeakMap<NativeChatBlock, HwpxEdit | null>()
function editOf(block: NativeChatBlock): HwpxEdit | null {
  if (block.type !== 'tool-result' || block.isError) {
    return null
  }
  let edit = blockEdits.get(block)
  if (edit === undefined) {
    edit = changedFile(block.output) ?? null
    blockEdits.set(block, edit)
  }
  return edit
}

const NO_EDITS: ReadonlyMap<string, ReadonlyMap<string, HwpxEdit>> = new Map()

/** Each turn's edits by undo id. A row outside a turn stands under its own id. */
export function hwpxEditsByTurn(
  messages: readonly NativeChatMessage[],
  turnKeys: readonly (string | undefined)[]
): ReadonlyMap<string, ReadonlyMap<string, HwpxEdit>> {
  if (!jeonbukUI || !scenes.edit) {
    return NO_EDITS
  }
  const edits = new Map<string, Map<string, HwpxEdit>>()
  for (const [index, message] of messages.entries()) {
    if (message.role !== 'assistant') {
      continue
    }
    for (const block of message.blocks) {
      const edit = editOf(block)
      if (!edit) {
        continue
      }
      const key = turnKeys[index] ?? message.id
      const group = edits.get(key) ?? new Map<string, HwpxEdit>()
      group.set(edit.undoId, edit)
      edits.set(key, group)
    }
  }
  return edits
}

// The tool rows fold away. Keep each edit with the answer, or its turn bar until the answer arrives.
export function placeHwpxEdits(
  edits: ReadonlyMap<string, ReadonlyMap<string, HwpxEdit>>,
  slots: readonly NativeChatTranscriptSlot[],
  spacingScale = 1
) {
  if (!edits.size) {
    return
  }
  const holders = new Map<string, NativeChatMessageSlot>()
  for (const slot of slots) {
    if (slot.kind !== 'message' || slot.leaving === 'row') {
      continue
    }
    const keys =
      slot.turnKey === undefined
        ? (slot.workRun ?? [slot.message]).map((member) => member.id)
        : [slot.turnKey]
    for (const key of keys) {
      if (edits.has(key) && (slot.endsResponse || !holders.has(key))) {
        holders.set(key, slot)
      }
    }
  }
  for (const [key, group] of edits) {
    const holder = holders.get(key)
    if (holder) {
      holder.hwpxEdits = [...(holder.hwpxEdits ?? []), ...group.values()]
      holder.estimatedHeight += group.size * HWPX_EDIT_CARD_PX * spacingScale
    }
  }
}
