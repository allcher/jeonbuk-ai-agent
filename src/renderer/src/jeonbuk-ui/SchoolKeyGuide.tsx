import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, ExternalLink, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { SchoolKeyPreview } from '#shared/jeonbuk'
import scenes from '../../../shared/jeonbuk-scenes.json'
import { jeonbukUI } from './mode'

const site = 'https://ai.jbe.go.kr/'
const instructions = 'https://docs.factchat.kr/docs/jbe/api-gateway/getting-started/authentication'

export function SchoolKeyGuide({
  busy,
  confirm
}: {
  busy: boolean
  confirm: (id: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [preview, setPreview] = useState<SchoolKeyPreview | null>()
  const [failed, setFailed] = useState(false)
  const id = useId()
  const guide = useRef<HTMLDivElement>(null)
  const enabled = jeonbukUI && scenes.connect
  useLayoutEffect(() => {
    if (connecting) {
      guide.current?.scrollTo(0, 0)
      const unsubscribe = window.api.app.onSchoolKeyCopy?.((candidate) => {
        setPreview(candidate)
        if (candidate) {
          guide.current?.scrollTo(0, 0)
        }
      })
      void window.api.shell.openUrl(site).catch(() => setFailed(true))
      return unsubscribe
    }
    return undefined
  }, [connecting])
  function stop() {
    setConnecting(false)
    setOpen(false)
    setPreview(undefined)
    setFailed(false)
  }
  return (
    <div className="flex min-h-0 flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        {enabled && !connecting && (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            aria-describedby={`${id}-notice`}
            onClick={() => {
              setOpen(true)
              setConnecting(true)
            }}
          >
            전북AI 연결하기 <ExternalLink className="size-3.5" />
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => (connecting ? stop() : setOpen(!open))}
        >
          {connecting ? '복사 확인 멈추기' : '키 받는 법'}{' '}
          <ChevronDown className={open ? 'size-4 rotate-180' : 'size-4'} />
        </Button>
      </div>
      {enabled && !connecting && (
        <p id={`${id}-notice`} className="text-xs text-muted-foreground">
          연결하기를 누르면 이 창이 열린 동안만 새로 복사한 글이 키인지 확인합니다.
        </p>
      )}
      <div
        ref={guide}
        hidden={!open}
        id={id}
        role="region"
        aria-label="전북AI 로그인과 키 발급 순서"
        tabIndex={0}
        className="scrollbar-sleek min-h-0 w-full overflow-y-auto rounded-md border bg-muted/30 p-3 text-sm break-keep focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [@media(max-height:22rem)]:p-2"
      >
        {connecting && (
          <div className="mb-3 space-y-2" role="status">
            {preview ? (
              <>
                <strong>이 키로 연결할까요? (끝 네 글자 {preview.suffix})</strong>
                <p>
                  전북AI에서 복사한 키가 맞을 때만 연결하세요. 저장 뒤 같은 키가 복사되어 있으면
                  비웁니다. 키는 다른 사람과 공유하지 마세요.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setPreview(undefined)
                      void confirm(preview.id)
                    }}
                  >
                    이 키로 연결
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={stop}>
                    취소
                  </Button>
                </div>
              </>
            ) : preview === null ? (
              <p>복사한 키를 확인할 수 없습니다. 위 칸에 직접 붙여 넣어 주세요.</p>
            ) : (
              <p>
                {busy
                  ? '키를 확인하고 있습니다.'
                  : '로그인 → 왼쪽 아래 API Gateway → API 키 생성 → 복사한 뒤 이 창을 누르세요.'}
              </p>
            )}
            {failed && !preview && (
              <p>인터넷 연결을 확인하고 아래 전북AI 주소를 다시 눌러 주세요.</p>
            )}
          </div>
        )}
        <ol hidden={!!preview} className="space-y-3">
          <li>
            1. 전북교육청 AI교육플랫폼(AIEP) 아이디는 대부분 이미 있습니다. 모르면 학교의 AIEP
            관리자 선생님께 물어보세요. 비밀번호를 잊었으면 관리자 선생님이 바꿔 줍니다.
          </li>
          <li>
            2.{' '}
            <Button
              type="button"
              variant="link"
              size="inline"
              className="h-auto align-baseline underline"
              aria-label="전북AI 열기"
              onClick={() => void window.api.shell.openUrl(site)}
            >
              전북AI({site}) <ExternalLink className="size-3.5" />
            </Button>
            를 열고 <strong>입장하기</strong>를 누릅니다. 공지 창이 뜨면 <strong>확인</strong>을
            누르고 로그인합니다.
          </li>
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
              3. 왼쪽 아래 <strong>API Gateway</strong>를 누릅니다.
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
              4. <strong>API 키 생성</strong>을 누르고 나온 키를 복사합니다.
              {connecting
                ? ' 이 창으로 돌아와 끝 네 글자를 확인하세요.'
                : ' 위 칸에 붙여 넣으세요.'}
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
              5.{' '}
              <strong>{connecting && preview !== null ? '이 키로 연결' : '확인하고 저장'}</strong>을
              누릅니다. 키는 다른 사람과 공유하지 마세요.
            </p>
          </li>
        </ol>
        <p hidden={!!preview} className="mt-2 text-xs text-muted-foreground">
          설명용 그림입니다. 실제 화면과 다를 수 있습니다.
        </p>
        <div className="mt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void window.api.shell.openUrl(instructions)}
          >
            공식 발급 안내 <ExternalLink className="size-3.5" />
          </Button>
        </div>
        <p className="mt-2 text-xs">
          무료 크레딧만 있으면 키를 만들 수 없습니다. 키 만들기가 거절되면 결제하지 말고 학교 관리자
          선생님께 물어보세요.
        </p>
      </div>
    </div>
  )
}
