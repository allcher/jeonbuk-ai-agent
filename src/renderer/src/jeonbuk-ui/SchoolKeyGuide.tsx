import { useId, useState } from 'react'
import { ChevronDown, Copy, ExternalLink, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'

const site = 'https://ai.jbe.go.kr/'
const instructions = 'https://docs.factchat.kr/docs/jbe/api-gateway/getting-started/authentication'

export function SchoolKeyGuide() {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        키 받는 법 <ChevronDown className={open ? 'size-4 rotate-180' : 'size-4'} />
      </Button>
      <div
        hidden={!open}
        id={id}
        className="mt-2 max-h-[36vh] overflow-auto rounded-md border bg-muted/30 p-3 text-sm"
      >
        <ol className="space-y-3">
          <li className="flex items-center gap-3">
            <div
              aria-hidden
              className="grid h-14 w-28 shrink-0 grid-cols-[1fr_2fr] overflow-hidden rounded border bg-background text-xs"
            >
              <div className="col-span-2 border-b bg-muted px-1">전북AI</div>
              <div className="flex items-end border-r p-1">
                <span className="h-2 w-full rounded-sm bg-primary" />
              </div>
              <div className="space-y-1 p-1">
                <div className="h-1.5 rounded bg-muted" />
                <div className="h-1.5 w-2/3 rounded bg-muted" />
              </div>
            </div>
            <p>
              1. 전북AI에 로그인하고 왼쪽 아래 <strong>API Gateway</strong>를 누르세요.
            </p>
          </li>
          <li className="flex items-center gap-3">
            <div
              aria-hidden
              className="flex h-14 w-28 shrink-0 flex-col items-center justify-center gap-1 rounded border bg-background text-xs"
            >
              API Gateway
              <span className="flex items-center gap-1 rounded bg-primary px-2 py-0.5 text-primary-foreground">
                <KeyRound className="size-3" />
                API 키 생성
              </span>
            </div>
            <p>
              2. <strong>API 키 생성</strong>을 누르고 발급된 키를 복사하세요.
            </p>
          </li>
          <li className="flex items-center gap-3">
            <div
              aria-hidden
              className="flex h-14 w-28 shrink-0 items-center justify-center rounded border bg-background"
            >
              <span className="flex items-center gap-2 rounded border px-2 py-1">
                ••••••
                <Copy className="size-3.5" />
              </span>
            </div>
            <p>
              3. 위의 키 칸에 붙여 넣고 <strong>확인하고 저장</strong>을 누르세요. 키는 다른 사람과
              공유하지 마세요.
            </p>
          </li>
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">
          설명용 그림입니다. 실제 화면과 다를 수 있습니다.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => void window.api.shell.openUrl(site)}>
            전북AI 열기 <ExternalLink className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void window.api.shell.openUrl(instructions)}
          >
            공식 발급 안내 <ExternalLink className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  )
}
