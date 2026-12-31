import { dayAfter, localDay } from '#shared/jeonbuk-todos'

const days = '일월화수목금토'
const datePattern =
  /(?:(\d{4})\s*(?:년|[./-])\s*)?(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})\s*일?|오늘|내일|모레|(?:(?:다음|이번)\s*주\s*)?[월화수목금토일]요일|(\d{1,2})일(?![간째])/
const timePattern = /(?:(오전|오후)\s*)?(\d{1,2})(?:\s*시(?:\s*(\d{1,2})분|\s*(반))?|:(\d{2}))/
const compact = (s: string) => s.replaceAll(/\s/g, '')

function quoted(source: string, text: string) {
  const token = compact(text)
  if (!token) {
    return false
  }
  let start = source.indexOf(token)
  while (start >= 0) {
    const before = source[start - 1] ?? ''
    const after = source[start + token.length] ?? ''
    if (!(/\d/.test(before) && /^\d/.test(token)) && !(/\d/.test(after) && /\d$/.test(token))) {
      return true
    }
    start = source.indexOf(token, start + 1)
  }
  return false
}

function valueOfDate(found: RegExpMatchArray, today: Date): string {
  const [text, year, month, day, dayOnly] = found
  if (month || dayOnly) {
    const m = month ? Number(month) - 1 : today.getMonth()
    const d = Number(day ?? dayOnly)
    const y = year ? Number(year) : today.getFullYear()
    const value = new Date(y, m, d, 12)
    if (!year && month) {
      if (m - today.getMonth() < -6) {
        value.setFullYear(y + 1)
      }
      if (m - today.getMonth() > 6) {
        value.setFullYear(y - 1)
      }
    }
    if (m !== value.getMonth() || d !== value.getDate() || (year && value.getFullYear() !== y)) {
      return ''
    }
    return localDay(value)
  }
  if (text.endsWith('요일')) {
    const index = days.indexOf(text.slice(-3, -2))
    const offset = ((index + 6) % 7) - ((today.getDay() + 6) % 7)
    return localDay(
      dayAfter(
        today,
        offset + (text.startsWith('다음') || (offset < 0 && !text.startsWith('이번')) ? 7 : 0)
      )
    )
  }
  return localDay(dayAfter(today, text === '오늘' ? 0 : text === '내일' ? 1 : 2))
}

function valueOfTime(found: RegExpMatchArray): string {
  const [, ampm, hour, minutes, half, clock] = found
  let h = Number(hour)
  const m = Number(minutes ?? clock ?? (half ? 30 : 0))
  if (ampm && (h > 12 || h < 1)) {
    return ''
  }
  if (ampm) {
    h = (h % 12) + (ampm === '오후' ? 12 : 0)
  }
  if (h > 23 || m > 59) {
    return ''
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function deadline(text: string, today: Date, quote = text, time = text, proposed = '') {
  const source = compact(text)
  const dateMatch = quoted(source, quote) ? quote.match(datePattern) : null
  const timeMatch = quoted(source, time) ? time.match(timePattern) : null
  const due = dateMatch ? valueOfDate(dateMatch, today) : ''
  const dueTime = due && timeMatch ? valueOfTime(timeMatch) : ''
  let dateWarning = Boolean(
    (quote !== text && quote && !dateMatch) ||
    (dateMatch && !due) ||
    (time !== text && time && !timeMatch) ||
    (timeMatch && !dueTime) ||
    (proposed && proposed !== due)
  )
  if (dateMatch && due) {
    const token = compact(dateMatch[0])
    const after = source.slice(source.lastIndexOf(token) + token.length)
    const weekday = after.match(
      /^(?:일)?(?:\(([일월화수목금토])(?:요일)?\)|([일월화수목금토])요일)/
    )
    if (weekday && days[new Date(`${due}T12:00:00`).getDay()] !== (weekday[1] ?? weekday[2])) {
      dateWarning = true
    }
  }
  return {
    due,
    dueTime,
    dateWarning,
    dateText: dateMatch?.[0].trim() ?? '',
    timeText: timeMatch?.[0] ?? ''
  }
}
