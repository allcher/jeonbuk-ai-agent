import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { constants } from 'node:fs'
import { copyFile, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { checksum } from './portable.mjs'

const ticket = randomUUID().replaceAll('-', '')

async function waitForExit(pid) {
  for (let attempt = 0; attempt < 600; attempt++) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      return error.code === 'ESRCH'
    }
    await wait(100)
  }
  return false
}

function openLauncher(file, recovery = false) {
  return new Promise((resolve) => {
    const child = spawn(file, [], {
      cwd: dirname(file),
      env: {
        ...process.env,
        JBAI_UPDATE_TICKET: ticket,
        ...(recovery && { JBAI_RECOVER_AFTER: '0' })
      },
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    })
    child.once('error', () => resolve(false))
    child.once('exit', (code) => resolve(code === 0))
  })
}

async function swap(pid, launcher, pending, original, expected) {
  if (
    !/^\d+$/.test(pid) ||
    !/\.exe$/i.test(launcher) ||
    dirname(launcher) !== dirname(pending) ||
    !/^\.jbai-[0-9a-f-]{36}\.part$/.test(basename(pending)) ||
    ![original, expected].every((s) => /^[a-f0-9]{64}$/.test(s))
  ) {
    return
  }
  if (process.send) {
    process.send('ready')
    process.disconnect()
  }
  if (!(await waitForExit(Number(pid)))) {
    return
  }
  const backup = `${pending}.previous`
  if ((await checksum(launcher)) !== original) {
    return
  }
  let copied = false
  let replaced = false
  try {
    if ((await checksum(pending)) !== expected) {
      throw new Error('받은 파일이 바뀌었습니다.')
    }
    await copyFile(launcher, backup, constants.COPYFILE_EXCL)
    copied = true
    if ((await checksum(backup)) !== original || (await checksum(launcher)) !== original) {
      throw new Error('쓰던 파일이 바뀌었습니다.')
    }
    // Both names are in the same directory. The original stays in place until the atomic rename.
    await rename(pending, launcher)
    replaced = true
    if ((await checksum(launcher)) === expected && (await openLauncher(launcher))) {
      await unlink(backup).catch(() => {})
      return
    }
  } catch {
    // Check the exact files again before either restoring or starting the previous version.
  }
  if (replaced) {
    if ((await checksum(backup)) !== original || (await checksum(launcher)) !== expected) {
      return
    }
    await rename(backup, launcher)
  } else {
    if (copied) {
      await unlink(backup).catch(() => {})
    }
    if ((await checksum(pending).catch(() => null)) === expected) {
      await unlink(pending).catch(() => {})
    }
  }
  if ((await checksum(launcher)) === original) {
    await openLauncher(launcher, true)
  }
}

async function withProgress() {
  const progress = spawn(join(dirname(process.execPath), 'UpdateWait.exe'), [ticket], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']
  })
  const closed = new Promise((resolve) => {
    progress.once('error', resolve)
    progress.once('exit', resolve)
  })
  try {
    const signal = AbortSignal.timeout(12000)
    const ready = await Promise.race([once(progress.stdout, 'data', { signal }), closed])
    if (Array.isArray(ready) && ready[0].toString().trim() === 'ready') {
      await swap(...process.argv.slice(2))
    }
  } finally {
    // EOF also closes the progress window if this helper is interrupted.
    progress.stdin.end()
    await closed
  }
}

if (process.platform === 'win32' && process.send) {
  await withProgress()
}
