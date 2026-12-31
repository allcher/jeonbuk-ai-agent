import { Plug, Unplug } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import { Button } from '@/components/ui/button'
import { ToolDetails, useToolView } from './teacher-tools'

export default function Tools({ bot, settings }: { bot: Bot; settings: () => void }) {
  const botId = bot.id
  const { view, send, busy, feedback } = useToolView(botId)
  const selected = new Set(view?.selected.map((tool) => tool.id))
  const options = view?.available.filter((tool) => !selected.has(tool.id)) ?? []
  return (
    <section className="jb-content">
      <h1>{bot.name}의 도구</h1>
      {feedback}
      {view &&
        (!view.enabled ? (
          <div className="mt-5 rounded-md border bg-card p-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <Unplug className="size-4" />
              도구 연결 꺼짐
            </h2>
            <p className="my-2">쓰려면 먼저 설정에서 도구 연결을 켜세요.</p>
            <Button size="sm" variant="outline" onClick={settings}>
              설정 열기
            </Button>
          </div>
        ) : (
          <>
            <p className="mb-4">
              연결한 도구는 새 대화부터 쓸 수 있습니다. 연결을 끊으면 바로 멈춥니다.
            </p>
            <h2 className="font-semibold" role="status">
              연결한 도구 {view.selected.length}개
            </h2>
            {[...view.selected, ...options].map((tool, index) => {
              const active = selected.has(tool.id)
              return (
                <div key={tool.id}>
                  {index === view.selected.length && (
                    <h2 className="mt-6 font-semibold">연결할 수 있는 도구</h2>
                  )}
                  <div className="my-3 flex flex-wrap items-start justify-between gap-3 rounded-md border bg-card p-4">
                    <ToolDetails tool={tool} />
                    <Button
                      variant={active ? 'outline' : 'default'}
                      size="sm"
                      disabled={busy}
                      aria-label={`${tool.title} ${active ? '연결 끊기' : '연결하기'}`}
                      onClick={() =>
                        void send({ action: 'select', botId, id: tool.id, enabled: !active })
                      }
                    >
                      {active ? (
                        <>
                          <Unplug />
                          연결 끊기
                        </>
                      ) : (
                        <>
                          <Plug />
                          연결하기
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )
            })}
            <div className="mt-5 border-t pt-4">
              <h2 className="font-semibold">전북AI 도구</h2>
              <p className="mt-1 mb-3">
                목록을 불러온 뒤 필요한 묶음을 고르세요. 도구 실행은 키 하나로 하루 200번까지입니다.
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void send({ action: 'discover', botId })}
              >
                전북AI 목록 불러오기
              </Button>
              <div className="mt-3 flex flex-wrap gap-2">
                {view.suites.map((suite) => (
                  <Button
                    size="sm"
                    variant="outline"
                    key={suite.id}
                    disabled={busy}
                    title={suite.id}
                    onClick={() => void send({ action: 'list', botId, suite: suite.id })}
                  >
                    {suite.title} 도구 보기
                  </Button>
                ))}
              </div>
            </div>
            <div className="mt-5 border-t pt-4">
              <h2 className="font-semibold">이 컴퓨터의 학교 도구</h2>
              <p className="mt-1 mb-3">
                {view.schoolReady
                  ? '위에서 이 봇에 연결할 학교 도구를 고르세요. 폴더 연결을 끊으면 모든 봇에서 학교 도구가 빠집니다.'
                  : '둘째 판 도구와 미리 준비한 SchoolPractice2 연습 자료를 사용합니다. 파일을 확인한 뒤 도구를 보여 드립니다.'}
              </p>
              <p className="mb-3 text-sm">
                연습 자료는 암호화되지 않습니다. 실제 쪽지나 학생 정보는 넣지 마세요.
              </p>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void send({ action: view.schoolReady ? 'disconnectSchool' : 'school', botId })
                }
              >
                {view.schoolReady ? '학교 도구 폴더 연결 끊기' : '학교 도구 폴더 고르기'}
              </Button>
            </div>
            {busy && <p role="status">확인하는 중…</p>}
          </>
        ))}
    </section>
  )
}
