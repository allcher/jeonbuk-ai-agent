import type { Bot } from '#shared/bot-types'

export default function ToolCatalog({ bot }: { bot: Bot }) {
  return (
    <section className="min-h-0 overflow-auto">
      <h2 className="jb-path">도구 사용 안내</h2>
      <div className="space-y-4 p-4">
        <div>
          <strong className="wrap-anywhere">{bot.name}에게만 연결</strong>
          <p>다른 봇이 쓸 도구는 왼쪽에서 그 봇을 골라 따로 연결하세요.</p>
        </div>
        <div>
          <strong>보내기 전 확인</strong>
          <p>
            전북AI에 보낼 내용과 학교 후보로 담을 내용을 매번 보여 드립니다. 이름이나 연락처가
            있으면 거절하세요.
          </p>
        </div>
        <div>
          <strong>자료 확인</strong>
          <p>도구가 보낸 자료는 대화 아래에 표시됩니다. 봇에게는 성공 여부만 알려 줍니다.</p>
        </div>
      </div>
    </section>
  )
}
