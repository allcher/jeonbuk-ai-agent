import { weekdayNotice } from './hwpx-edit.mjs'
import { checkSummary } from './approval-summary.mjs'

const calendar =
  /(?<!\d)(?:(\d{4})[ \t]*(?:년|[./-])[ \t]*)?(\d{1,2})[ \t]*(월|[./-])[ \t]*(\d{1,2})(?![\d:])(?:[ \t]*(일|\.))?(?:[ \t]*(?:[(（]\s*([일월화수목금토])(?:요일)?\s*[)）]|([일월화수목금토])요일))?/g
const clock =
  /(?<!\d)(?:(오전|오후)[ \t]*)?(\d{1,2})(?:[ \t]*시(?!간|수|차)(?:[ \t]*(\d{1,2})[ \t]*분)?|[ \t]*:[ \t]*(\d{1,2})(?!\d))/g
const money =
  /(?<!\d)(?:(?<![가-힣])금[ \t]*)?(?=\d)((?:\d[\d,]*(?:\.\d+)?[ \t]*(?:[십백천]?[만억]|[십백천])[ \t]*){0,5}(?:\d[\d,]*(?:\.\d+)?)?)[ \t]*원(?:[ \t]*\((금?[영일이삼사오육칠팔구십백천만억조경]+원)\))?/g
const people = /(?<!\d)(\d[\d,]*)[ \t]*(?:명|인(?![원증당]))/g
const documentNumber =
  /[가-힣A-Za-z][가-힣A-Za-z0-9·]{0,39}[ \t]*[-‐–－][ \t]*\d+(?:-\d+)*호?|제[ \t]*\d+(?:-\d+)*[ \t]*호|(?<![\d-])\d{4}-\d+(?![\d-])호?/g
const compact = (text) => text.replace(/\s/g, '')
const digits = (text) => text.replaceAll(',', '')

export function references(text) {
  return new Set(text.match(documentNumber))
}

function won(value) {
  let words = ''
  for (const [i, group] of String(value)
    .match(/\d{1,4}(?=(?:\d{4})*$)/g)
    .toReversed()
    .entries()) {
    if (+group) {
      words = ['', '만', '억', '조'][i] + words
      for (const [j, digit] of [...group].toReversed().entries()) {
        if (+digit) {
          words = '일이삼사오육칠팔구'[+digit - 1] + ['', '십', '백', '천'][j] + words
        }
      }
    }
  }
  return `금${value.toLocaleString('ko-KR')}원(금${words || '영'}원)`
}

function amountOf(text) {
  let value = 0
  const scale = { 십: 10, 백: 100, 천: 1000, 만: 10000, 억: 100000000 }
  for (const [, amount, small, large] of compact(digits(text)).matchAll(
    /(\d+(?:\.\d+)?)([십백천]?)([만억]?)/g
  )) {
    value += Number(amount) * (scale[small] ?? 1) * (scale[large] ?? 1)
  }
  return Math.abs(Math.round(value) - value) < 1e-7 ? Math.round(value) : value
}

const exact = (text, pattern) => [...text.matchAll(pattern)].find((m) => m[0] === text)

function sameDay(a, b) {
  if (+a[2] !== +b[2] || +a[4] !== +b[4] || (a[1] && b[1] && a[1] !== b[1])) {
    return false
  }
  const left = a[6] || a[7]
  const right = b[6] || b[7]
  if (left && right && left !== right) {
    return false
  }
  const year = a[1] || b[1]
  const weekday = left || right
  if (year && weekday) {
    const date = `${year}. ${a[2]}. ${a[4]}.(${weekday})`
    try {
      return !weekdayNotice(date, 0, date.length)
    } catch {
      return false
    }
  }
  return !year && left !== right ? 'partial' : true
}

// A forwarded fact may change notation, never become a substring of an unrelated fact.
export function sameSourceValue(original, value) {
  const a = original.trim().normalize('NFKC')
  const b = value.trim().normalize('NFKC')
  const day = exact(a, calendar)
  if (day) {
    const other = exact(b, calendar)
    return other && sameDay(day, other)
  }
  const cash = exact(a, money)
  const other = cash && exact(b, money)
  return other && amountOf(cash[1]) === amountOf(other[1])
}

export function sourceMatch(text, value) {
  const raw = value.trim().normalize('NFKC')
  const source = text.normalize('NFKC')
  const day = exact(raw, calendar)
  if (day) {
    let partial = false
    for (const match of source.matchAll(calendar)) {
      const same = sameDay(day, match)
      if (same === true) {
        return true
      }
      partial ||= same === 'partial'
    }
    return partial ? 'partial' : false
  }
  const cash = exact(raw, money)
  if (cash) {
    const amount = amountOf(cash[1])
    if ([...withUnits(source).matchAll(money)].some((m) => amountOf(m[1]) === amount)) {
      return true
    }
    return [...source.matchAll(/\d[\d,]*/g)].some((m) => Number(digits(m[0])) === amount)
      ? 'partial'
      : false
  }
  const part = compact(digits(raw))
  const all = compact(digits(source))
  if (!part) {
    return false
  }
  for (let at = all.indexOf(part); at >= 0; at = all.indexOf(part, at + 1)) {
    if (/^\d/.test(part) && /\d/.test(all[at - 1])) {
      continue
    }
    if (/\d$/.test(part) && /\d/.test(all[at + part.length])) {
      continue
    }
    return true
  }
  return false
}

// The HWPX reader returns table rows with pipes. Units are often only in the header.
function withUnits(text) {
  let columns = []
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trimStart().startsWith('|')) {
        columns = []
        return line
      }
      const cells = line.split('|').map((cell) => cell.trim())
      const units = cells.map((cell) => {
        const label = cell.replace(/\s/g, '')
        if (/^(?:채용|참여|대상)?인원(?:[(（]명[)）])?$/.test(label)) {
          return '명'
        }
        const unit =
          /^(?:금액|단가|합계|총액|총계|소요금액|합계금액|예산액?)[(（](천원|원)[)）]$/.exec(
            label
          )?.[1]
        return unit ?? (/^(?:금액|단가|소요금액|합계금액|예산액)$/.test(label) ? '원' : undefined)
      })
      if (units.some(Boolean) && !cells.some((v) => /\d/.test(v))) {
        columns = units
      }
      return cells
        .map((cell, i) => {
          const unit = units[i - 1] ?? columns[i]
          return unit && /^\d[\d,]*$/.test(cell) ? cell + unit : cell
        })
        .join(' | ')
    })
    .join('\n')
}

const past =
  /지난\s*해|작년|전\s*년(?:도)?|전\s*학년도|(?:지난|예전|이전|과거)\s*(?:학기|학년도|(?:수요|실태|설문|만족도)?\s*조사|설문|실적|기록)/

// Keep numbers in the current sentence even when a comparison shares the paragraph.
function currentPlan(text, rememberPast) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (!past.test(line)) {
        return line
      }
      return line
        .split(/(?<=[가-힣][.?!。])\s+|[;；]|\s+(?=올해|금년|이번|지난해|작년|전년도|예전 조사)/)
        .filter((part) => {
          if (!past.test(part)) {
            return true
          }
          rememberPast(part)
          return false
        })
        .join(' ')
    })
    .join('\n')
}

export function approvalFacts(source, issues, questions) {
  const knownFacts = new Set()
  const historical = new Set()
  const written = new Set()
  const days = new Map()
  const roles = new Map()
  function format(text, facts = written) {
    const original = facts !== written
    const problem = (message) => {
      if (facts === knownFacts) {
        questions.add(`자료의 ${message}`)
      } else if (!original) {
        issues.add(message)
      }
    }
    let previous
    return text
      .replace(calendar, (raw, year, month, separator, day, dot, short, long, index) => {
        if (!year && separator !== '월' && !short && !long && !dot) {
          return raw
        }
        if (!year && previous && /^\s*[~∼～–-]\s*$/.test(text.slice(previous.end, index))) {
          year = previous.year
        }
        previous = { year, end: index + raw.length }
        const date = `${year ? `${year}. ` : ''}${Number(month)}. ${Number(day)}.`
        const weekday = short || long
        let notice
        try {
          const check = date + (weekday ? `(${weekday})` : '')
          notice = weekdayNotice(check, 0, check.length)
        } catch (error) {
          notice = error.message
        }
        if (notice) {
          if (!year && weekday) {
            if (!original) {
              questions.add(`${date}의 요일을 확인하려면 연도를 알려 주세요.`)
            }
          } else {
            problem(`${raw.trim()} 요일·날짜 확인: ${notice}`)
          }
        }
        if (facts === knownFacts && weekday && !notice) {
          days.set(date, weekday)
        }
        facts.add(`날짜 ${date}`)
        const show = weekday || days.get(date)
        return date + (show ? `(${show})` : '')
      })
      .replace(clock, (raw, half, h, minute, m) => {
        const hour = half ? (Number(h) % 12) + (half === '오후' ? 12 : 0) : Number(h)
        const minutes = Number(minute ?? m ?? 0)
        if ((half && (+h < 1 || +h > 12)) || hour >= 24 || minutes >= 60) {
          problem(`${raw} 시각을 확인해 주세요.`)
        }
        const time = [hour, minutes].map((v) => String(v).padStart(2, '0')).join(':')
        facts.add(`시각 ${time}`)
        return time
      })
      .replace(money, (raw, amount, words) => {
        const value = amountOf(amount)
        if (!Number.isSafeInteger(value)) {
          problem(`${raw} 금액을 확인해 주세요.`)
          return raw
        }
        const formatted = won(value)
        if (words && !formatted.includes(`(${words.replace(/^금?/, '금')})`)) {
          problem(`${raw} 금액의 숫자와 한글 표기를 확인해 주세요.`)
        }
        facts.add(`금액 ${value.toLocaleString('ko-KR')}원`)
        return formatted
      })
      .replace(people, (raw, n, index, line) => {
        const role = /(전교생|학부모|학생|교사|인솔자|교직원)\s*[:：]?\s*$/.exec(
          line.slice(Math.max(0, index - 12), index)
        )?.[1]
        if (role && facts === knownFacts) {
          if (!roles.has(role)) {
            roles.set(role, new Set())
          }
          roles.get(role).add(digits(n))
        } else if (
          !original &&
          role &&
          roles.has(role) &&
          knownFacts.has(`인원 ${digits(n)}명`) &&
          !roles.get(role).has(digits(n))
        ) {
          issues.add(
            `${role} 인원은 자료의 ${[...roles.get(role)].join('명, ')}명과 대조해 주세요.`
          )
        }
        facts.add(`인원 ${digits(n)}명`)
        return raw
      })
  }

  const current = currentPlan(withUnits(source), (part) => format(part, historical))
  const normalized = format(current, knownFacts)
  const known = references(source)
  function verify(lines, body) {
    const text = lines.join('\n')
    for (const number of references(text)) {
      if (!known.has(number)) {
        issues.add(`자료에 없는 문서 번호 “${number}”입니다. 원문 그대로 쓰세요.`)
      }
    }
    const calculated = checkSummary(normalized, body.join('\n'), issues, questions)
    for (const key of written) {
      if (knownFacts.has(key) || key === calculated) {
        continue
      }
      if (historical.has(key) || historical.has(key.replace(/^날짜 \d{4}\. /, '날짜 '))) {
        issues.add(`‘${key}’ 값은 지난 기록에만 나옵니다. 이번 계획의 값을 확인해 주세요.`)
      } else {
        issues.add(`자료에 없는 ${key}입니다.`)
      }
    }
  }
  return { format, verify }
}
