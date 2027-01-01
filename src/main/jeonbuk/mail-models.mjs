import { displayModel, providerOf } from './model-catalog.mjs'
import { scenes } from './scenes.mjs'

const jobs = new Map([
  ['claude-haiku-5-5', '간단한 질문, 정리, 짧은 글'],
  ['claude-sonnet-5-6', '프로그램과 게임 만들기, 수업 설계, 복잡한 문서 작성'],
  ['claude-opus-5-6', '여러 문서를 견주는 긴 보고서'],
  ['gpt-6.3-astra', '선생님이 이번 부탁에서 Astra 또는 아스트라를 직접 지정한 경우에만 사용']
])

export function mailModels(models) {
  if (!scenes.assistant || !scenes.mailModels) {
    return []
  }
  const cheap = models.find((m) => m.id === 'claude-haiku-5-5')?.rates
  return [...jobs].flatMap(([id, job]) => {
    const model = models.find(
      (m) => m.id === id && (!m.kind || m.kind === 'llm') && !m.quoteOnly && m.status !== '대화만'
    )
    if (!model) {
      return []
    }
    const expensive =
      cheap && model.rates
        ? model.rates.input + model.rates.output > cheap.input + cheap.output
        : id !== 'claude-haiku-5-5'
    return [{ id, label: model.label || displayModel(id), job, expensive }]
  })
}

export function modelGuide(models) {
  if (!models?.length) {
    return ''
  }
  return [
    'school_mail로 맡길 때 선생님이 지정한 모델을 우선합니다. 아래 목록 밖이면 임의로 다른 모델에 맡기지 말고 선생님이 직접 골라야 한다고 알리세요.',
    '쉬운 일은 크레딧이 적게 드는 모델을 쓰세요. 기본 모델을 그대로 쓰면 model은 비우세요. 다른 모델은 model에 아래 이름을 넣으면 새 대화에서 일합니다. 크레딧이 많이 드는 모델은 꼭 필요할 때만 reason에 까닭을 적으세요. 답에 어떤 모델로 맡겼는지 notice를 한 줄 옮기세요.',
    ...models.map((m) => `${m.label} · ${m.job} · 크레딧 ${m.expensive ? '많음' : '적음'}`)
  ].join('\n')
}

export function chosenModel(lease, args, turn) {
  if (args.model === undefined || args.model === '') {
    return
  }
  const model = turn?.models?.find((m) => m.id === args.model || m.label === args.model)
  if (
    !scenes.mailModels ||
    !turn?.id ||
    !lease.sessionId ||
    lease.row.role !== 'assistant' ||
    args.action === 'reply' ||
    !model
  ) {
    throw new Error('만능봇이 맡길 수 있는 모델 목록에서 골라 주세요.')
  }
  if (model.id === 'gpt-6.3-astra' && !turn.requestedAstra) {
    const sonnet = turn.models.find((m) => m.id === 'claude-sonnet-5-6')
    if (!sonnet) {
      throw new Error('지금은 소넷 5.6으로 맡길 수 없어요. 사용할 모델을 직접 골라 주세요.')
    }
    return sonnet
  }
  if (model.expensive && (typeof args.reason !== 'string' || !args.reason.trim())) {
    throw new Error('크레딧이 많이 드는 모델이 필요한 까닭을 적어 주세요.')
  }
  return model
}

// Only the pending school_mail can seed its own new chat. Never update the saved bot.
export function mailLaunch(pending, bot, sessionId, payload) {
  if (!scenes.assistant || !scenes.mailModels || !payload?.includes('schoolMail')) {
    return bot
  }
  let receipt
  try {
    receipt = JSON.parse(payload)?.schoolMail
  } catch {
    return bot
  }
  if (!receipt) {
    return bot
  }
  const mail = pending.get(receipt)
  if (
    !mail?.model ||
    !mail.local ||
    mail.signal.aborted ||
    mail.sessionId !== sessionId ||
    mail.to.botId !== bot.id ||
    bot.agent !== 'opencode' ||
    mail.started
  ) {
    throw new Error('이 부탁에 맞는 담당 봇과 모델을 확인하지 못했습니다.')
  }
  mail.started = true
  const id = mail.model.id
  return { ...bot, launch: { model: `${providerOf(id)}/${id}` } }
}
