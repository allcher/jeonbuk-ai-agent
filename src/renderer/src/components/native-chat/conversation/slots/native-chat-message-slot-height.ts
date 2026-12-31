import { HWPX_EDIT_CARD_PX } from '@/jeonbuk-ui/hwpx-edits'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import {
  estimateNativeChatRowHeight,
  nativeChatRowContentMetrics
} from '../../viewport/virtualization/native-chat-row-height-estimate'
import type { NativeChatTranscriptSlotsInput } from './native-chat-transcript-input'
import type { NativeChatMessageSlot } from './native-chat-transcript-slots'

/** A message slot's own height estimate, before joins and its action row adjust it. */
export function nativeChatMessageSlotHeight(
  message: NativeChatMessage,
  slot: Pick<
    NativeChatMessageSlot,
    | 'receipt'
    | 'status'
    | 'turnDiff'
    | 'openedPullRequests'
    | 'hwpxEdits'
    | 'folded'
    | 'needsYou'
    | 'webhookSetupCard'
  >,
  typography: NativeChatTranscriptSlotsInput['typography']
): number {
  const edits = (slot.hwpxEdits?.length ?? 0) * HWPX_EDIT_CARD_PX * (typography?.spacingScale ?? 1)
  const height = estimateNativeChatRowHeight(
    nativeChatRowContentMetrics(message, typography),
    {
      hasReceipt: slot.receipt !== undefined,
      hasStatus: slot.status !== undefined,
      hasTurnDiff: slot.turnDiff !== undefined,
      turnDiffFileCount: slot.turnDiff?.files.length,
      hasOpenedPullRequests: (slot.openedPullRequests?.length ?? 0) > 0,
      folded: slot.folded,
      webhookSetupCard: slot.webhookSetupCard,
      needsYouCount: slot.needsYou?.length
    },
    typography
  )
  return height + edits
}
