import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'

// Finish this turn locally. The provider never sees the MCP response or a retry request.
export function answerLocally(res: ServerResponse, model: string, stream: boolean, text: string) {
  const message = {
    id: `msg_${randomUUID().replaceAll('-', '')}`,
    type: 'message',
    role: 'assistant',
    model,
    stop_reason: 'end_turn',
    stop_sequence: null,
    content: [{ type: 'text', text }],
    usage: { input_tokens: 0, output_tokens: 0 }
  }
  if (!stream) {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(message))
    return
  }
  const events = [
    { type: 'message_start', message: { ...message, content: [], stop_reason: null } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 0 }
    },
    { type: 'message_stop' }
  ]
  res
    .writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    .end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))
}
