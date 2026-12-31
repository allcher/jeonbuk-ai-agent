import assert from 'node:assert/strict'
import { DatabaseSync, backup } from 'node:sqlite'
import { closeSync, mkdirSync, mkdtempSync, openSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

assert.equal(process.platform, 'win32')
assert.ok(process.argv[2], '시험용 상위 폴더가 필요합니다.')
const dir = mkdtempSync(join(resolve(process.argv[2]), 'sqlite-'))
const name = 'profile-state.db'
const result = []
try {
  for (const length of [101, 159]) {
    const parent = join(dir, 'a'.repeat(length - dir.length - name.length - 2))
    mkdirSync(parent)
    const file = join(parent, name)
    const db = new DatabaseSync(file)
    try {
      db.exec('CREATE TABLE lesson(id INTEGER); INSERT INTO lesson VALUES(17)')
      for (const suffix of [
        `.backup.${Date.now()}-${randomUUID()}.db.owner-abcdefgh.12345.${Date.now()}.abcdef1234567.tmp`,
        '.small.tmp'
      ]) {
        const tmp = file + suffix
        closeSync(openSync(tmp, 'wx'))
        try {
          await backup(db, tmp)
          const copy = new DatabaseSync(tmp, { readOnly: true })
          try {
            assert.equal(copy.prepare('SELECT id FROM lesson').get().id, 17)
          } finally {
            copy.close()
          }
          result.push({ source: file.length, temporary: tmp.length, copied: true })
        } catch (error) {
          if (!String(error.message).includes('unable to open database file') || tmp.length < 260) {
            throw error
          }
          result.push({ source: file.length, temporary: tmp.length, error: error.message })
        }
      }
    } finally {
      db.close()
    }
    const reopened = new DatabaseSync(file, { readOnly: true })
    try {
      assert.equal(reopened.prepare('SELECT id FROM lesson').get().id, 17)
    } finally {
      reopened.close()
    }
  }
  console.log(JSON.stringify({ result, originalReopened: 2 }))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
