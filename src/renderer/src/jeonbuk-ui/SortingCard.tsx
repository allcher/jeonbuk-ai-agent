import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import scenes from '../../../shared/jeonbuk-scenes.json'
import type { SchoolDesk, SchoolRow, Sorting } from '#shared/jeonbuk-folders'
import type { AskAnswerSelection } from '#shared/native-chat/input/questions/native-chat-ask-answer'
import { SchoolQuestionCard } from './SchoolQuestionCard'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { messageOf, school, type useSchoolFolders } from './use-school-folders'

type FileRow = Sorting['files'][number] & { savedAs?: string; suggestion?: string }
type Report = Omit<Sorting, 'files'> & {
  workroom?: boolean
  counts?: { before: number; after: number; same: number }
  files: FileRow[]
}
type Folders = ReturnType<typeof useSchoolFolders>
const showReport = 'school-show-sorting'
const undoFinished = 'school-undo-finished'
let resultLabel = ''
const subscribers = new Set<() => void>()

function publishResult(report?: Sorting) {
  const next = !report?.files.length
    ? ''
    : report.foldersOnly
      ? '새로 만든 폴더 보기'
      : '정리 결과 보기'
  if (resultLabel !== next) {
    resultLabel = next
    subscribers.forEach((notify) => notify())
  }
}

function subscribe(notify: () => void) {
  subscribers.add(notify)
  return () => subscribers.delete(notify)
}

export function SortingResultButton() {
  const label = useSyncExternalStore(subscribe, () => resultLabel)
  return scenes.sort && label ? (
    <Button size="xs" variant="ghost" onClick={() => window.dispatchEvent(new Event(showReport))}>
      {label}
    </Button>
  ) : null
}

function destinations(desk: SchoolDesk) {
  return desk.rows.filter((row) => row.role === 'folder' && !row.outside)
}

function choices(file: FileRow, rows: SchoolRow[]) {
  const options: { label: string; folderId?: string; create?: string }[] = [
    { label: '그대로 두기' },
    ...rows.map((row) => ({ label: row.name, folderId: row.id }))
  ]
  if (file.suggestion && !rows.some((row) => row.name === file.suggestion)) {
    options.push({ label: `‘${file.suggestion}’ 할일 추가하기`, create: file.suggestion })
  }
  return options
}

function ResultTable({ files }: { files: FileRow[] }) {
  if (!files.length) {
    return <p className="text-sm">작업실의 ‘정리할 파일’에 자료를 넣어 주세요.</p>
  }
  return (
    <div className="scrollbar-sleek min-h-0 overflow-auto rounded-md border">
      <table className="w-full table-fixed text-left text-sm [overflow-wrap:anywhere]">
        <thead className="sticky top-0 bg-muted text-foreground">
          <tr>
            <th scope="col" className="w-1/3 px-3 py-2 font-medium">
              파일
            </th>
            <th scope="col" className="w-1/3 px-3 py-2 font-medium">
              지금 위치
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              까닭
            </th>
          </tr>
        </thead>
        <tbody>
          {files.map((file) => (
            <tr key={file.name} className="border-t align-top">
              <th scope="row" className="px-3 py-2 font-normal">
                {file.name}
              </th>
              <td className="px-3 py-2">
                {file.restored
                  ? '원래 자리'
                  : (file.location ?? (file.uncertain ? '선택 대기' : '그대로 둠'))}
                {file.savedAs && !file.restored && (
                  <div className="mt-0.5 text-xs text-muted-foreground">{file.savedAs}</div>
                )}
              </td>
              <td className="px-3 py-2">
                {file.issue ?? (file.restored ? '되돌렸어요' : file.reason)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SortingCard({ folders }: { folders: Folders }) {
  const [report, setReport] = useState<Report>()
  const [rows, setRows] = useState<SchoolRow[]>([])
  const [open, setOpen] = useState(false)
  const [showTable, setShowTable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [warning, setWarning] = useState('')
  const changing = useRef(false)
  const picked = useRef<AskAnswerSelection[]>([])
  const [hasPicks, setHasPicks] = useState(false)
  const [keepAll, setKeepAll] = useState(false)
  const latest = useRef(0)
  const seen = useRef<string | undefined>(undefined)
  const ready = scenes.sort && folders.desk.rows.some((row) => row.role === 'assistant')

  useEffect(() => {
    if (!ready) {
      return
    }
    let live = true
    async function refresh(source: 'open' | 'changed' | 'initial' | 'button') {
      if (changing.current) {
        return
      }
      const number = ++latest.current
      try {
        const desk = await school({ action: 'report' })
        if (!live || number !== latest.current || changing.current) {
          return
        }
        const result: Report | undefined = desk.sorting
        publishResult(result)
        if (source === 'button') {
          return
        }
        if (!result?.files.length) {
          if (source === 'open') {
            toast.info('아직 정리한 파일이 없어요.')
          }
          return
        }
        if (source !== 'open' && result.foldersOnly) {
          return
        }
        if (source === 'initial' && !result.files.some((file) => file.uncertain)) {
          seen.current = result.id
          return
        }
        if (source !== 'open' && (!result.workroom || seen.current === result.id)) {
          return
        }
        seen.current = result.foldersOnly ? undefined : result.id
        picked.current = []
        setHasPicks(false)
        setKeepAll(false)
        setReport(result)
        setRows(destinations(desk))
        setWarning('')
        setShowTable(false)
        setOpen(true)
      } catch (error) {
        if (live && number === latest.current) {
          toast.error(messageOf(error))
        }
      }
    }
    void refresh('initial')
    const show = () => void refresh('open')
    const afterUndo = () => void refresh('button')
    const off = window.api.app.onSchoolFilesChanged?.(() => void refresh('changed'))
    window.addEventListener(showReport, show)
    window.addEventListener(undoFinished, afterUndo)
    return () => {
      live = false
      publishResult()
      off?.()
      window.removeEventListener(showReport, show)
      window.removeEventListener(undoFinished, afterUndo)
    }
  }, [ready])

  if (!ready || !report) {
    return null
  }
  const id = report.id
  const counts = report.counts
  const pending = report.workroom
    ? report.files.filter((file) => file.uncertain && !file.location)
    : []
  const moved = report.files.filter((file) => file.location && !file.restored).length
  const restored = report.files.filter((file) => file.restored).length
  const stayed = report.files.length - moved - restored - pending.length
  const description = [
    moved && `${moved}개 옮김`,
    restored && `${restored}개 되돌림`,
    stayed && `${stayed}개 그대로`,
    pending.length && `${pending.length}개는 답을 기다려요`
  ]
    .filter(Boolean)
    .join(' · ')
  const questions = pending.map((file) => ({
    question: `${file.name}\n${file.reason}. 어디에 둘까요?`,
    multiSelect: false,
    required: true as const,
    options: choices(file, rows)
  }))

  async function apply(selections?: AskAnswerSelection[]) {
    if (changing.current || folders.busy) {
      return
    }
    changing.current = true
    latest.current++
    setBusy(true)
    setWarning('')
    try {
      let desk: SchoolDesk
      if (!selections) {
        desk = await school({ action: 'undo', id })
      } else {
        const current = await school({ action: 'report' })
        if (
          current.sorting?.id !== id ||
          !pending.every((file) =>
            current.sorting?.files.some((row) => row.name === file.name && row.uncertain)
          )
        ) {
          throw new Error('정리 결과가 바뀌었어요. 표를 다시 열어 주세요.')
        }
        const byName = new Map(destinations(current).map((row) => [row.name, row.id]))
        const answers = []
        for (const [index, file] of pending.entries()) {
          const pick = selections[index]
          const option = questions[index]?.options[pick?.indices[0] ?? -1]
          const name = option?.create ?? pick?.other?.trim()
          let folderId = option?.folderId
          if (name) {
            folderId = byName.get(name)
            if (!folderId) {
              const bot = await folders.add({ action: 'createFolder', name })
              if (!bot) {
                throw new Error('새 폴더를 만들지 못했어요. 이름을 확인해 주세요.')
              }
              const updated = await school({ action: 'list' })
              folderId = destinations(updated).find((row) => row.botId === bot.id)?.id
              if (!folderId) {
                throw new Error('새 폴더가 목록에 없어요. 다시 확인해 주세요.')
              }
              byName.set(name, folderId)
            }
          } else if (!option || (folderId && byName.get(option.label) !== folderId)) {
            throw new Error('고른 폴더가 바뀌었어요. 표를 다시 열어 주세요.')
          }
          answers.push({ name: file.name, folderId })
        }
        desk = await school({ action: 'sortAnswer', id, answers })
      }
      setRows(destinations(desk))
      setReport(desk.sorting)
    } catch (error) {
      setWarning(messageOf(error))
    } finally {
      setBusy(false)
      changing.current = false
      if (!selections) {
        window.dispatchEvent(new Event(undoFinished))
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !changing.current && setOpen(value)}>
      <DialogContent
        className={
          pending.length
            ? 'flex max-h-[90dvh] flex-col gap-4 sm:max-w-3xl lg:max-w-6xl'
            : 'flex max-h-[90dvh] flex-col gap-4 sm:max-w-3xl'
        }
        busy={busy}
      >
        <DialogHeader>
          <DialogTitle>
            {report.foldersOnly
              ? '새로 만든 폴더'
              : pending.length
                ? '자리를 골라 주세요'
                : '파일 정리 결과'}
          </DialogTitle>
          <DialogDescription>
            {report.foldersOnly
              ? report.undoable
                ? `폴더 ${report.files.length}개와 담당 봇을 만들었어요.`
                : '폴더와 봇을 되돌린 결과예요.'
              : description
                ? `전체 ${report.files.length}개 · ${description}`
                : '정리할 파일이 없어요.'}
          </DialogDescription>
        </DialogHeader>
        {report.foldersOnly ? (
          <ul className="scrollbar-sleek min-h-0 divide-y overflow-auto rounded-md border text-sm [overflow-wrap:anywhere]">
            {report.files.map((folder) => (
              <li key={folder.name} className="px-3 py-2">
                {folder.name}
                {!report.undoable && ` · ${folder.reason}`}
              </li>
            ))}
          </ul>
        ) : pending.length ? (
          <div className="grid min-h-0 grid-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-5">
            <div
              className={
                showTable
                  ? 'hidden min-h-0 flex-col lg:col-span-2 lg:flex'
                  : 'flex min-h-0 flex-col lg:col-span-2'
              }
            >
              <SchoolQuestionCard
                key={id}
                look={{
                  frameClassName: 'bg-transparent',
                  renderQuestion: (content) => (
                    <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{content}</span>
                  )
                }}
                prompt={{ questions }}
                submitLabel={keepAll ? '그대로 두기' : '여기로 옮기기'}
                draft={{
                  selections: pending.map(() => []),
                  otherText: pending.map(() => ''),
                  onChange: (selections, text) => {
                    setKeepAll(
                      selections.length > 0 && selections.every((indices) => indices[0] === 0)
                    )
                    picked.current = selections.map((indices, index) => {
                      const choice = indices.find((i) => i >= 0)
                      if (choice !== undefined) {
                        return { indices: [choice] }
                      }
                      const other = text[index]?.trim()
                      return indices.length && other ? { indices: [], other } : { indices: [0] }
                    })
                    setHasPicks(picked.current.some((pick) => !!pick.other || !!pick.indices[0]))
                  }
                }}
                isSubmitting={busy}
                requiresEveryAnswer
                allowOther
                freeTextInputs={pending.map(() => ({
                  placeholder: '직접 적으면 새 폴더를 만들어요',
                  typedValue: true
                }))}
                onAnswer={(picks) => void apply(picks)}
              />
            </div>
            <div
              className={
                showTable
                  ? 'flex min-h-0 flex-col lg:col-span-3'
                  : 'hidden min-h-0 flex-col lg:col-span-3 lg:flex'
              }
            >
              <ResultTable files={report.files} />
            </div>
          </div>
        ) : (
          <ResultTable files={report.files} />
        )}
        {counts && counts.before > 0 && (
          <p className="text-xs text-muted-foreground" role="status">
            {counts.before === counts.after && counts.same === counts.before
              ? `파일 ${counts.same}개 모두 처음과 내용이 같아요.`
              : `처음 ${counts.before}개, 확인한 파일 ${counts.after}개예요. ${counts.same}개는 내용이 같아요. 나머지를 확인해 주세요.`}
          </p>
        )}
        {report.remaining > 0 && (
          <p className="text-sm">
            {report.remaining}개가 더 있어요. 한 번 더 정리를 부탁해 주세요.
          </p>
        )}
        {warning && (
          <p role="alert" className="text-sm text-destructive">
            {warning}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {pending.length > 0 && (
            <Button
              variant="ghost"
              className="mr-auto lg:hidden"
              disabled={busy}
              onClick={() => setShowTable(!showTable)}
            >
              {showTable ? '자리 고르기' : '표 보기'}
            </Button>
          )}
          {report.undoable && (
            <Button variant="outline" disabled={busy} onClick={() => void apply()}>
              <Undo2 />
              되돌리기
            </Button>
          )}
          {pending.length > 0 ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void apply(hasPicks ? picked.current : pending.map(() => ({ indices: [0] })))
              }
            >
              {hasPicks ? '고른 파일만 옮기기' : '남은 파일 모두 그대로 두기'}
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              닫기
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
