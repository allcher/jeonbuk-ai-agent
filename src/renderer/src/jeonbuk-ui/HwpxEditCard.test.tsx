// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import type { SchoolDesk, SchoolRequest } from '#shared/jeonbuk-folders'
import { HwpxEditCard } from './HwpxEditCard'
import type { HwpxEdit } from './hwpx-edits'

let kept: SchoolDesk['hwpx']
let changed: Set<() => void>
const change: HwpxEdit = {
  undoId: '',
  name: '모임.hwpx',
  before: '12일(화)',
  after: '15일(금)'
}

/** Each card is one this window never drew, as after a restart; its own storage is empty. */
async function open() {
  cleanup()
  localStorage.clear()
  change.undoId = `hwpx:${createNonSecureContextUuid()}`
  await act(async () => {
    render(<HwpxEditCard change={change} />)
  })
}
beforeEach(() => {
  kept = 'kept'
  changed = new Set()
  Object.assign(window, {
    api: {
      app: {
        onSchoolFilesChanged(fn: () => void) {
          changed.add(fn)
          return () => changed.delete(fn)
        },
        async schoolDesk({ action }: SchoolRequest): Promise<SchoolDesk> {
          if (action === 'undo') {
            kept = 'restored'
            const files = [{ name: change.name, reason: '', restored: true }]
            return { rows: [], sorting: { id: '', at: '', remaining: 0, undoable: false, files } }
          }
          return { rows: [], hwpx: kept }
        }
      }
    }
  })
})
afterEach(cleanup)

it('stays undone when the app stops right after the undo', async () => {
  await open()
  await act(async () => {
    fireEvent.click(screen.getByText('되돌리기'))
  })
  expect(screen.getByText('처음 문서로 되돌렸습니다.')).toBeTruthy()
  await open()
  expect(screen.queryByText('되돌리기')).toBeNull()
  expect(screen.getByText('처음 문서로 되돌렸습니다.')).toBeTruthy()
})

it('offers the undo again after a restart while the edit stands', async () => {
  await open()
  await open()
  expect(screen.getByText('되돌리기')).toBeTruthy()
})

it('offers nothing once the kept original is gone, and follows a change made elsewhere', async () => {
  await open()
  kept = 'gone'
  await act(async () => changed.forEach((fn) => fn()))
  expect(screen.queryByText('되돌리기')).toBeNull()
  expect(screen.getByText('보관한 고치기 전 문서가 없습니다.')).toBeTruthy()
})
