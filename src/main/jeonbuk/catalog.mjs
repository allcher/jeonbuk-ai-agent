import { randomUUID } from 'node:crypto'
import { safeIntroduction } from './team.mjs'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join, relative, isAbsolute, sep } from 'node:path'

export const intakeName = '정리할 파일'
function contains(parent, child) {
  const rel = relative(parent, child)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)
}
function same(a, b) {
  return a.toLowerCase() === b.toLowerCase()
}
export class FolderCatalog {
  constructor(profile) {
    this.profile = profile
    this.file = join(profile, 'school-catalog.json')
    this.data = existsSync(this.file)
      ? JSON.parse(readFileSync(this.file, 'utf8'))
      : { folders: [] }
  }
  save(next) {
    const tmp = `${this.file}.${randomUUID()}`
    writeFileSync(tmp, JSON.stringify(next), { flag: 'wx', flush: true })
    renameSync(tmp, this.file)
    this.data = next
    this.publishMap?.()
  }
  rows() {
    return this.data.assistant ? [this.data.assistant, ...this.data.folders] : this.data.folders
  }
  byBot(botId) {
    return this.rows().find((row) => row.botId === botId)
  }
  checkRoot(root) {
    const current = this.data.intake
    if (current && (contains(current, root) || contains(root, current))) {
      throw new Error('정리할 파일 폴더와 겹칩니다. 서로 다른 폴더를 골라 주세요.')
    }
    for (const row of this.data.folders) {
      if (contains(row.root, root) || contains(root, row.root)) {
        throw new Error(
          '이미 추가한 폴더와 겹칩니다. 그 안이나 상위 폴더가 아닌 다른 폴더를 골라 주세요.'
        )
      }
    }
  }
  checkName(name, except) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim() !== name ||
      name.length > 64 ||
      /[\p{Cc}\\/]/u.test(name)
    ) {
      throw new Error(
        '봇 이름은 한 줄로 1자부터 64자까지 사용할 수 있습니다. 폴더 이름을 확인해 주세요.'
      )
    }
    if (this.rows().some((row) => row.botId !== except && same(row.name, name))) {
      throw new Error('같은 이름의 봇이 있습니다. 이름이 다른 폴더를 골라 주세요.')
    }
  }
  candidate(root) {
    this.checkRoot(root)
    const name = basename(root)
    this.checkName(name)
    return name
  }
  attach(root, bot, introduction, creation) {
    const name = this.candidate(root)
    if (!bot?.id || bot.name !== name || this.byBot(bot.id)) {
      throw new Error('폴더와 봇의 이름이 다르거나 이미 연결된 봇입니다. 다시 골라 주세요.')
    }
    const row = { id: randomUUID(), botId: bot.id, role: 'folder', name, root }
    if (creation) {
      row.creation = creation
    }
    if (typeof introduction === 'string' && introduction.trim()) {
      row.introduction = this.description(row, introduction)
    }
    this.save({ ...this.data, folders: [...this.data.folders, row] })
    return row
  }
  noteContact(botId, contact) {
    const row = this.byBot(botId)
    const prior = row?.creation?.contact
    if (
      !prior ||
      prior === 'teacher' ||
      prior === contact ||
      (prior === 'other' && contact === 'mail')
    )
      return
    const changed = { ...row, creation: { ...row.creation, contact } }
    this.save({
      ...this.data,
      folders: this.data.folders.map((item) => (item === row ? changed : item))
    })
  }
  description(row, value) {
    return safeIntroduction(row.name, value, (text) => this.mentionsFile?.(row, text))
  }
  introduce(id, value) {
    const row = this.data.folders.find((item) => item.id === id)
    if (
      !row ||
      typeof value !== 'string' ||
      Array.from(value).length > 300 ||
      /[\p{Cc}]/u.test(value.replace(/[\r\n]/g, ''))
    ) {
      throw new Error('목록에서 폴더를 선택하고 소개를 300자 이내로 적어 주세요.')
    }
    const changed = { ...row, introduction: this.description(row, value) }
    this.save({
      ...this.data,
      folders: this.data.folders.map((item) => (item === row ? changed : item))
    })
  }
  remove(id) {
    const row = this.data.folders.find((item) => item.id === id)
    if (!row) {
      throw new Error('목록에 없는 폴더입니다. 새로고침해 주세요.')
    }
    this.save({ ...this.data, folders: this.data.folders.filter((item) => item !== row) })
    return row
  }
  checkAssistant(name) {
    if (
      typeof name !== 'string' ||
      Array.from(name).length > 20 ||
      /[<>\r\n\u2028\u2029]/.test(name)
    ) {
      throw new Error('만능봇 이름은 꺾쇠와 줄바꿈 없이 20자까지 적어 주세요.')
    }
    this.checkName(name, this.data.assistant?.botId)
  }
  setAssistant(bot, confirmed = true) {
    const old = this.data.assistant
    if (
      !bot?.id ||
      (old && old.botId !== bot.id) ||
      this.data.folders.some((row) => row.botId === bot.id)
    ) {
      throw new Error('만능봇으로 연결할 수 없는 봇입니다. 만능봇 이름을 확인해 주세요.')
    }
    this.checkAssistant(bot.name)
    const assistant = {
      id: old?.id ?? randomUUID(),
      role: 'assistant',
      botId: bot.id,
      name: bot.name
    }
    this.save({ ...this.data, assistant, named: confirmed })
    return assistant
  }
  setIntake(root) {
    this.checkRoot(root)
    this.save({ ...this.data, intake: root })
  }
}
