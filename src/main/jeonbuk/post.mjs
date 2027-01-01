import { chosenModel, mailLaunch } from './mail-models.mjs'
import { mailSources } from './mail-sources.mjs'
import { onTeam } from './workroom.mjs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { read, save } from './folder.mjs'

export class MailLimit {
  constructor(profile) {
    this.file = join(profile, 'school-mail-count.json')
    this.count = read(this.file) ?? 0
    this.turn = 0
  }
  reset() {
    this.turn++
    this.count = 0
    save(this.file, 0)
  }
  reserve() {
    if (this.count >= 20) {
      throw new Error('쪽지가 많아 멈췄습니다. 지금까지의 결과를 선생님께 알려 주세요.')
    }
    const turn = this.turn
    save(this.file, ++this.count)
    return () => {
      if (turn === this.turn) {
        save(this.file, --this.count)
      }
    }
  }
}

function validateMail({ action, recipient, message }, categories) {
  if (
    typeof message !== 'string' ||
    message.length > 2000 ||
    !message.trim() ||
    message.includes(String.fromCharCode(0))
  ) {
    throw new Error('쪽지 내용은 빈칸을 제외하고 한 글자 이상, 전체 2000자 이내로 적어 주세요.')
  }
  if (
    typeof recipient !== 'string' ||
    (action === 'reply'
      ? !/^msg_[0-9a-f]{12}$/.test(recipient)
      : !['question', 'handoff'].includes(action) || !categories.includes(recipient))
  ) {
    throw new Error(
      action === 'reply'
        ? '답장할 쪽지 번호를 확인해 주세요.'
        : '쪽지를 받을 봇 이름과 보내는 방식을 확인해 주세요.'
    )
  }
}

export function createPost(catalog, activity, limit, delegations) {
  const pending = new Map()
  post.launch = (bot, sessionId, payload) => mailLaunch(pending, bot, sessionId, payload)
  return post
  function post(lease, args, turn, requestSignal) {
    const { row, signal } = lease
    if (args.receipt) {
      const mail = pending.get(args.receipt)
      if (!mail || mail.signal !== signal) {
        throw new Error('쪽지 확인 시간이 끝났습니다. 함께 보는 기록을 확인해 주세요.')
      }
      clearTimeout(mail.timer)
      pending.delete(args.receipt)
      if (args.failed === true) {
        mail.release()
        return '실패'
      }
      if (!/^msg_[0-9a-f]{12}$/.test(args.id)) {
        throw new Error('쪽지 번호를 확인해 주세요.')
      }
      if (mail.model && !mail.started) {
        throw new Error(
          '고른 모델로 새 대화가 열렸는지 확인하지 못했습니다. 같은 부탁은 다시 보내지 마세요.'
        )
      }
      activity.record(row.name, mail.action, mail.to.name, {
        id: args.id,
        from: row.botId,
        to: mail.to.botId,
        local: mail.local
      })
      catalog.noteContact(mail.to.botId, mail.local ? 'mail' : 'other')
      if (mail.local) {
        const answer = delegations.waitForReply(
          args.id,
          row,
          mail.to,
          turn,
          requestSignal ?? signal,
          mail.sources
        )
        return mail.model
          ? answer.then((result) => ({
              ...result,
              model: mail.model.label,
              notice: `이 일은 ${mail.model.label}로 맡겼습니다.`
            }))
          : answer
      }
      return '전달했습니다.'
    }
    validateMail(
      args,
      catalog
        .rows()
        .filter(onTeam)
        .map((other) => other.name)
    )
    const { recipient, action } = args
    const model = chosenModel(lease, args, turn)
    const reply = action === 'reply'
    if (reply && delegations?.has(recipient)) {
      return delegations.reply(recipient, row, args.message)
    }
    const to = reply
      ? catalog.byBot(activity.sender(recipient, row.botId))
      : catalog.rows().find((r) => r.name === recipient)
    if (!to || !onTeam(to) || to.botId === row.botId) {
      throw new Error(
        reply ? '답장할 쪽지와 보낸 봇이 목록에 있는지 확인해 주세요.' : '다른 봇을 골라 주세요.'
      )
    }
    if (reply && activity.entries.some((e) => e.receipt?.id === recipient && e.receipt.local)) {
      return delegations.reply(recipient, row, args.message)
    }
    const local = !!delegations && row.role === 'assistant' && to.role === 'folder' && !reply
    if (model && !local) {
      throw new Error('만능봇이 폴더봇에 맡길 때만 모델을 고를 수 있어요.')
    }
    const sources = mailSources(catalog, args.sources, local && turn)
    const release = limit.reserve()
    const receipt = randomUUID()
    const timer = setTimeout(() => pending.delete(receipt), 30000)
    timer.unref()
    pending.set(receipt, {
      signal,
      sessionId: lease.sessionId,
      sources,
      model,
      to,
      local,
      release,
      timer,
      action: reply ? '답' : '부탁'
    })
    return {
      receipt,
      local,
      recipient: reply ? recipient : to.botId,
      ...(sources.length
        ? { sources: sources.map(({ source, value }) => ({ source, value })) }
        : {}),
      ...(model ? { newChat: true } : {})
    }
  }
}
