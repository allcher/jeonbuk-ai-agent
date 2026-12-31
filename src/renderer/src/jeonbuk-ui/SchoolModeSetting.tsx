import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { jeonbukUI, schoolOrca } from './mode'

export function SchoolModeSetting() {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  if (!jeonbukUI && !schoolOrca) {
    return null
  }
  async function change() {
    if (busy) {
      return
    }
    setBusy(true)
    setNotice('')
    try {
      if (await window.api.app.setSchoolMode(schoolOrca ? 'teacher' : 'orca')) {
        await window.api.app.relaunch()
      }
    } catch {
      setNotice('사용 방식을 바꾸지 못했습니다. 앱을 닫고 다시 열어 확인해 주세요.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingsGroup title="사용 방식">
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="text-sm">{schoolOrca ? '오르카 그대로' : '교사용'}</p>
          <p className="text-xs text-muted-foreground">
            바꾸면 앱이 다시 시작됩니다. 작업을 먼저 저장해 주세요.
          </p>
          {notice && (
            <p role="alert" className="text-xs text-destructive">
              {notice}
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" disabled={busy} onClick={change}>
          {schoolOrca ? '교사용으로 바꾸기' : '오르카 그대로 사용'}
        </Button>
      </div>
    </SettingsGroup>
  )
}
