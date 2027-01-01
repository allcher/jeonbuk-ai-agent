import { toast } from 'sonner'
import { useEffect, useState } from 'react'
import { ArrowRightLeft, FolderInput, Undo2 } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type { Sorting } from '#shared/jeonbuk-folders'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import { sendMessageToAgent } from '@/lib/agent-session/messaging/agent-message-send'
import { openBotHomeTab, openBotChat } from '@/lib/bot-home-open'
import { messageOf, school, type useSchoolFolders } from './use-school-folders'

const organizing = new Set<string>()

export function Intake({
  bot,
  folders
}: { bot: Bot; folders?: ReturnType<typeof useSchoolFolders> } | { bot?: never; folders?: never }) {
  const desk = folders?.desk
  const reportOnly = !folders
  const [working, setWorking] = useState(false)
  const [missing, setMissing] = useState(false)
  const [actionNotice, setNotice] = useState('')
  const [reportNotice, setReportNotice] = useState('')
  const notice = reportNotice || actionNotice
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<Sorting>()
  const [pending, setPending] = useState<{ at: number; previous?: string }>()
  useEffect(() => {
    if (reportOnly) {
      return
    }
    let live = true
    let latest = 0
    async function check() {
      const request = ++latest
      try {
        const { sorting, missing } = await school({ action: 'report' })
        if (!live || request !== latest) {
          return
        }
        setReportNotice('')
        setMissing(!!missing)
        setResult(sorting)
        if (pending && sorting && sorting.id !== pending.previous) {
          setPending(undefined)
          setOpen(true)
        } else if (pending && Date.now() - pending.at > 120000) {
          setPending(undefined)
          setNotice('정리가 끝났는지 만능봇의 대화를 확인해 주세요.')
        }
      } catch (error) {
        if (live && request === latest) {
          setReportNotice(messageOf(error))
        }
      }
    }
    void check()
    window.addEventListener('school-ready', check)
    const timer = window.setInterval(() => void check(), pending ? 2000 : 10000)
    return () => {
      live = false
      window.removeEventListener('school-ready', check)
      window.clearInterval(timer)
    }
  }, [pending, reportOnly])
  async function organize() {
    if (!bot || pending || organizing.has(bot.id)) {
      return
    }
    organizing.add(bot.id)
    setWorking(true)
    setNotice('')
    try {
      const { sorting, intake, hasIntakeFiles } = await school(
        folders ? { action: 'report' } : { action: 'intakeStatus', botId: bot.id }
      )
      if (!folders && !hasIntakeFiles) {
        setNotice("작업실의 '정리할 파일' 폴더에 파일을 넣고 다시 눌러 주세요.")
        if (intake) {
          await window.api.shell.openFilePath(intake, LOCAL_EXECUTION_HOST_ID).catch(() => false)
        }
        return
      }
      const sessionId = await openBotChat(bot)
      if (!(await openBotHomeTab(bot))) {
        throw new Error('만능봇의 대화를 열어 주세요.')
      }
      const send = () =>
        sendMessageToAgent({
          worktreeId: folderWorkspaceKey(bot.folderWorkspaceId),
          target: { kind: 'structured-session', sessionId },
          prompt: '파일 정리하기'
        })
      let answer = await send()
      for (let attempt = 0; attempt < 20 && answer.status === 'not-ready'; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 400))
        answer = await send()
      }
      if (answer.status === 'unconfirmed') {
        throw new Error('만능봇의 대화에 정리 요청이 도착했는지 확인해 주세요.')
      }
      if (answer.status !== 'sent') {
        throw new Error('만능봇의 대화를 확인한 뒤 다시 눌러 주세요.')
      }
      setPending({ at: Date.now(), previous: sorting?.id })
    } catch (error) {
      setNotice(messageOf(error))
    } finally {
      organizing.delete(bot.id)
      setWorking(false)
    }
  }
  async function undo(id: string) {
    setWorking(true)
    setNotice('')
    try {
      const { sorting } = await school({ action: 'undo', id })
      window.dispatchEvent(new Event('school-undo-finished'))
      setResult(sorting)
    } catch (error) {
      setNotice(messageOf(error))
    } finally {
      setWorking(false)
    }
  }
  async function showResult() {
    setWorking(true)
    setNotice('')
    try {
      const { sorting } = await school({ action: 'report' })
      setResult(sorting)
      if (sorting) {
        setOpen(true)
      } else {
        toast.info('아직 정리한 파일이 없습니다.')
      }
    } catch (error) {
      toast.error(messageOf(error))
    } finally {
      setWorking(false)
    }
  }
  const name = desk?.intake?.split(/[\\/]/).at(-1)
  const organizeButton = (
    <Button
      size="sm"
      className="h-auto max-w-full whitespace-normal break-keep"
      disabled={working || !!pending || desk?.rows.length === 1}
      onClick={() => void organize()}
    >
      <ArrowRightLeft />
      {pending ? '만능봇이 정리하는 중' : '파일 정리하기'}
    </Button>
  )
  if (bot && !folders) {
    return (
      <div className="grid w-full max-w-md justify-items-center gap-2 break-keep [overflow-wrap:anywhere]">
        {organizeButton}
        <p className="text-xs text-muted-foreground" role="status">
          {notice || "'정리할 파일' 폴더에 넣은 파일을 알맞은 폴더로 나눕니다."}
        </p>
      </div>
    )
  }
  return (
    <div className={folders ? 'jb-intake grid gap-2 border-b pb-2' : 'shrink-0'}>
      {!folders || !desk ? (
        <Button size="xs" variant="ghost" disabled={working} onClick={showResult}>
          정리 결과 보기
        </Button>
      ) : missing ? (
        <>
          <p className="text-xs">
            정리할 파일 폴더가 없어졌습니다. 바탕 화면에 다시 만들 수 있습니다.
          </p>
          <Button
            size="sm"
            disabled={folders.busy}
            onClick={async () => {
              await folders.intake('recreate')
              setMissing(!!(await school({ action: 'report' })).missing)
            }}
          >
            정리 폴더 다시 만들기
          </Button>
        </>
      ) : desk.existing ? (
        <>
          <p className="text-xs">
            바탕 화면에 ‘정리할 파일’이 있습니다. 이 폴더를 쓸까요, 다른 이름으로 만들까요?
          </p>
          <Button size="sm" disabled={folders.busy} onClick={() => void folders.intake('existing')}>
            이 폴더 쓰기
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={folders.busy}
            onClick={() => void folders.intake('another')}
          >
            다른 이름으로 만들기
          </Button>
        </>
      ) : name ? (
        <>
          <p className="text-xs text-muted-foreground" title={desk.intake}>
            바탕 화면의 ‘{name}’에 정리할 문서를 넣어 주세요.{' '}
            {desk.rows.length === 1 && '받을 폴더를 먼저 추가하세요.'}
          </p>
          {organizeButton}
        </>
      ) : (
        <Button size="sm" variant="outline" onClick={() => void folders.intake('start')}>
          <FolderInput />
          정리할 파일 폴더 준비
        </Button>
      )}
      {folders && result && (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
          정리 결과 보기
        </Button>
      )}
      {notice && !open && (
        <p role="status" className="jb-warning text-xs">
          {notice}
        </p>
      )}
      {result && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>파일 정리 결과</DialogTitle>
              <DialogDescription>
                {new Date(result.at).toLocaleString('ko-KR')} · {result.files.length}개
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[55vh] overflow-auto">
              {result.files.some((file) => file.uncertain) && (
                <p role="status" className="jb-warning">
                  {result.files
                    .filter((file) => file.uncertain)
                    .map((file) => file.name)
                    .join(', ')}{' '}
                  · 이 파일은 어디에 둘까요?
                </p>
              )}
              {result.remaining > 0 && (
                <p role="status">
                  남은 파일 {result.remaining}개입니다.
                  {folders && ' 한 번 더 누르면 이어서 정리합니다.'}
                </p>
              )}
              {!result.files.length ? (
                <p>정리할 파일이 없습니다.</p>
              ) : (
                <table className="w-full table-fixed break-all text-left text-sm">
                  <thead>
                    <tr>
                      <th>파일</th>
                      <th className="w-[32%]">지금 위치</th>
                      <th>까닭</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.files.map((file) => (
                      <tr className="border-t" key={file.name}>
                        <td className="py-2 pr-2">{file.name}</td>
                        <td className="break-keep pr-2 [overflow-wrap:anywhere]">
                          {file.restored ? '되돌림' : (file.location ?? '그대로 둠')}
                        </td>
                        <td>{file.issue ?? file.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {notice && (
              <p className="jb-warning text-xs" role="status">
                {notice}
              </p>
            )}
            {result.undoable && (
              <Button disabled={working} variant="outline" onClick={() => void undo(result.id)}>
                <Undo2 />
                정리 되돌리기
              </Button>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
