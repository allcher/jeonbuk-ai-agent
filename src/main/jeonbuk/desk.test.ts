import { expect, it } from 'vitest'
import { createDesk } from './desk.mjs'

it('names an asked bot as the list does after its folder is renamed', async () => {
  const rows = [{ id: 'math', botId: 'bot', role: 'folder', name: '5학년 수학', root: 'C:\\가' }]
  const items = [
    { id: 'one', folder: 'math', name: '5학년 수학', state: 'done' },
    { id: 'two', folder: 'removed', name: '뺀 폴더', state: 'done' }
  ]
  const workspaces = {
    catalog: { rows: () => rows, data: {}, profile: '' },
    delegations: { items: () => items, notifications: () => [] }
  }
  const desk = createDesk(workspaces, undefined, undefined, undefined)
  rows[0].name = '6학년 수학'
  expect(await desk.handle({ action: 'delegations' })).toMatchObject({
    delegations: [{ ...items[0], name: '6학년 수학' }]
  })
})
