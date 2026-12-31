import { useState } from 'react'
import type { Bot } from '#shared/bot-types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { useSchoolFolders } from './use-school-folders'

export function AssistantName({
  folders,
  bot,
  first = false
}: {
  folders: ReturnType<typeof useSchoolFolders>
  bot: Bot
  first?: boolean
}) {
  const [value, setValue] = useState(first ? '' : bot.name)
  const [error, setError] = useState('')
  const { busy } = folders
  const name = value.trim() || '비서'
  const invalid = /[<>\r\n\u2028\u2029]/.test(value) || Array.from(name).length > 20
  const form = (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy || invalid) {
          return
        }
        if (await folders.rename(bot, name)) {
          setError('')
          setValue(name)
        }
      }}
    >
      <label className="grid gap-2 text-sm">
        비서 이름
        <Input
          autoComplete="off"
          placeholder="비서"
          value={value}
          onPaste={(e) => {
            if (/[\r\n\u2028\u2029]/.test(e.clipboardData.getData('text'))) {
              e.preventDefault()
              setError('한 줄로 적어 주세요.')
            }
          }}
          onChange={(e) => {
            setError('')
            setValue(e.target.value)
          }}
        />
      </label>
      {(invalid || error || folders.warning) && (
        <p role="alert" className="jb-warning text-sm">
          {invalid ? '이름은 꺾쇠 없이 20자까지 적어 주세요.' : error || folders.warning}
        </p>
      )}
      <Button className="justify-self-end" type="submit" disabled={busy || invalid}>
        {first ? '계속' : '이름 저장'}
      </Button>
    </form>
  )
  if (!first) {
    return form
  }
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>비서 이름을 정해 주세요</DialogTitle>
          <DialogDescription>
            비워 두면 ‘비서’로 시작합니다. 설정에서 언제든 바꿀 수 있습니다.
          </DialogDescription>
        </DialogHeader>
        {form}
      </DialogContent>
    </Dialog>
  )
}
