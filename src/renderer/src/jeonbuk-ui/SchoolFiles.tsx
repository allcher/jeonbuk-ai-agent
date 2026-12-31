import { LessonButtons } from './LessonButtons'
import { useEffect, useState } from 'react'
import { ChevronLeft, FileText, Folder, FolderOpen, RefreshCw, Undo2 } from 'lucide-react'
import type { SchoolRow } from '#shared/jeonbuk-folders'
import { school, messageOf } from './use-school-folders'
import type { SchoolFolderState } from '#shared/jeonbuk'
import { Button } from '@/components/ui/button'
import { HangulPreview } from './HangulPreview'

export function SchoolFiles({ row }: { row?: SchoolRow }) {
  return row ? (
    <FileTree key={row.id} row={row} />
  ) : (
    <p className="p-4 text-sm text-muted-foreground">
      작업할 폴더를 추가하면 여기에 파일이 보입니다.
    </p>
  )
}
function FileTree({ row }: { row: SchoolRow }) {
  const [folder, setFolder] = useState<SchoolFolderState>()
  const [parts, setParts] = useState<string[]>([])
  const [warning, setWarning] = useState('')
  const [revision, refresh] = useState(0)
  const [selected, select] = useState('')
  useEffect(() => {
    function reread() {
      if (row.role === 'assistant') {
        setParts((current) => (current.length ? [] : current))
      }
      refresh((n) => n + 1)
    }
    const off = window.api.app.onSchoolFilesChanged?.(reread)
    window.addEventListener('school-undo-finished', reread)
    return () => {
      window.removeEventListener('school-undo-finished', reread)
      off?.()
    }
  }, [row.role])
  useEffect(
    () =>
      window.api.app.onSchoolPicture?.((state) => {
        if (!state.busy) {
          refresh((n) => n + 1)
        }
      }),
    []
  )
  useEffect(() => {
    let live = true
    let running = false
    async function read() {
      if (running) {
        return
      }
      running = true
      try {
        await school({ action: 'select', id: row.id, folders: parts })
        const next = await window.api.app.schoolFolder?.('status')
        if (live && (!next?.id || next.id === row.id)) {
          setFolder(next)
          select((name) => (next?.files.some((file) => file.name === name) ? name : ''))
          setWarning('')
        }
      } catch (error) {
        if (live) {
          setFolder(undefined)
          setWarning(messageOf(error))
        }
      } finally {
        running = false
      }
    }
    void read()
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void read()
      }
    }, 8000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [row.id, parts, revision])
  async function restore() {
    try {
      await window.api.app.schoolFolder?.('restore', folder?.change?.id)
      refresh((n) => n + 1)
    } catch (error) {
      setWarning(messageOf(error))
    }
  }
  return (
    <>
      <div className="jb-path">
        {parts.length ? (
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="상위 폴더"
            onClick={() => {
              setParts(parts.slice(0, -1))
              select('')
            }}
          >
            <ChevronLeft />
          </Button>
        ) : (
          <FolderOpen className="size-4 shrink-0" />
        )}
        <span className="truncate" title={folder?.root}>
          {[row.role === 'assistant' ? '정리할 파일' : row.name, ...parts].join(' / ')}
        </span>
        <Button
          variant="ghost"
          className="ml-auto"
          size="icon-xs"
          aria-label="작업 폴더 새로고침"
          onClick={() => refresh((n) => n + 1)}
        >
          <RefreshCw />
        </Button>
      </div>
      {warning && (
        <p role="status" className="jb-warning p-3 text-xs">
          {warning}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        {folder && !folder.files.length && (
          <p className="p-3 text-sm text-muted-foreground">비어 있습니다.</p>
        )}
        {folder?.files.map((file) => (
          <Button
            variant="ghost-inset"
            key={file.name}
            className="jb-tree-row"
            title={file.name}
            data-current={file.name === selected}
            onClick={() => {
              if (file.directory) {
                setParts([...parts, file.name])
                select('')
              } else {
                select(file.name)
              }
            }}
          >
            {file.directory ? <Folder /> : <FileText />}
            <span className="truncate">{file.name}</span>
          </Button>
        ))}
      </div>
      {selected && <p className="break-all border-t p-3 text-xs">{selected}</p>}
      {/\.hwpx?$/i.test(selected) && (
        <HangulPreview
          key={selected}
          id={row.id}
          folders={parts}
          name={selected}
          close={() => select('')}
        />
      )}
      {/\.html$/i.test(selected) &&
        folder?.files.some((file) => file.name === selected && !file.directory) && (
          <LessonButtons category={row.name} name={selected} />
        )}
      {folder?.change && (
        <Button size="sm" variant="outline" onClick={() => void restore()}>
          <Undo2 />
          {folder.change.name} 되돌리기
        </Button>
      )}
    </>
  )
}
