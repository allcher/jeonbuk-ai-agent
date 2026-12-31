import { useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import type { Bot } from '#shared/bot-types'
import type { useSchoolFolders } from './use-school-folders'

export function DesktopSetup({
  folders,
  onPick
}: {
  folders: ReturnType<typeof useSchoolFolders>
  onPick: (bot: Bot) => void
}) {
  const [open, setOpen] = useState<boolean>()
  const [name, setName] = useState('연구대회')
  const [asked, setAsked] = useState('')
  const { desk, busy } = folders
  const conflict = asked === name ? desk.conflict : undefined
  async function create(mode: 'start' | 'existing' | 'another') {
    setAsked(name)
    const bot = await folders.add({ action: 'desktopFolders', name: name.trim(), mode })
    if (bot) {
      setOpen(false)
      onPick(bot)
    }
  }
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FolderPlus />
        바탕 화면에 폴더 만들기
      </Button>
      <Dialog open={open ?? (desk.rows.length === 1 && !desk.intake)} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>바탕 화면에서 시작하기</DialogTitle>
            <DialogDescription>
              {desk.intake
                ? '이미 준비한 정리할 파일 폴더는 그대로 둡니다.'
                : '‘정리할 파일’에는 나눌 자료를 넣으세요.'}{' '}
              작업 폴더를 만들면 같은 이름의 봇이 맡습니다.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (!conflict) {
                void create('start')
              }
            }}
          >
            <label className="grid gap-2 text-sm">
              작업 폴더 이름
              <Input
                maxLength={60}
                disabled={busy}
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setAsked('')
                }}
              />
            </label>
            {conflict && (
              <p role="status" className="text-sm">
                {conflict.names.join(', ')} ·{' '}
                {conflict.blocked
                  ? '같은 이름의 파일이나 연결된 폴더가 있습니다. 다른 이름으로 만들어 주세요.'
                  : '이미 있는 폴더를 그대로 쓸까요?'}
              </p>
            )}
            {folders.warning && (
              <p className="jb-warning text-sm" role="alert">
                {folders.warning}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" type="button" disabled={busy} onClick={() => setOpen(false)}>
                그만두기
              </Button>
              {conflict ? (
                <>
                  <Button
                    variant="outline"
                    type="button"
                    disabled={busy}
                    onClick={() => void create('another')}
                  >
                    다른 이름으로 만들기
                  </Button>
                  {!conflict.blocked && (
                    <Button type="button" disabled={busy} onClick={() => void create('existing')}>
                      그대로 쓰기
                    </Button>
                  )}
                </>
              ) : (
                <Button type="submit" disabled={busy || !name.trim()}>
                  {desk.intake ? '작업 폴더 만들기' : '폴더 두 개 만들기'}
                </Button>
              )}
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
