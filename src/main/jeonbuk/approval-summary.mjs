const date = /(?<!\d)(?:\d{4}\. )?\d{1,2}\. \d{1,2}\./g
const amount = /금([\d,]+)원/g
const headcount = /(?<!\d)(\d[\d,]*)[ \t]*(?:명|인(?![원증당]))/g
const timeLabel =
  /^(?:(?:행사|사업|시행|운영|실시|활동|체험학습|체험|방문|진행|계약|채용|근무|수업|구입|구매|납품|교육|연수)(?:예정)?)?(?:일시|일자|날짜|기간|일정|일|예정일)$/
const placeLabel =
  /^(?:행사|사업|운영|실시|활동|체험학습|체험|방문|진행|근무|교육|연수|납품|설치|수령|집합)?(?:장소|방문지|목적지|체험지|납품처|구입처)$/
const countLabel =
  /^(?:채용|선발|모집|구인|계약|예정|대상|참여|참가|참석|신청|수혜|교육|인솔|지원|운영|총|예상|학생|교사|구입|행사|사업)*(?:예정)?(?:인원수?|대상자?|자수|학생수|강사수|인원및대상|대상및인원|참여|참가|참석|전교생)$/
const totalLabel =
  /^(?:예산|소요|구입|구매|계약|사업|지출|지급|산출|비용|금액|예정|경비|사업비|예산액){0,3}(?:합계(?:액|금액)?|총계|총액|계|총(?:소요|구입|구매)?(?:금액|사업비|액|비용|예산액?|경비|예정액)?)$/
const budgetLabel =
  /^(?:소요|예상|예정|구입|구매|사업|계약|지급|지출|편성|산출|필요)*(?:예산액?|금액|경비|비용|사업비|소요액|구입비|예정액)$/
const incidental =
  /지난해|전년도|작년|설문|조사|사전\s*답사|사전\s*점검|신청서|동의서|제출|접수|회신|관련[ :：]|시행일|결재선|문서\s*번호|면접|서류\s*심사|사전\s*교육/
const amountColumn = /^(?:금액|합계금액|소요금액|예산액|합계|총액)(?:천?원)?$/
const clean = (s) => s.replace(/[(（](?:천?원|명)[)）]$/, '').replace(/\s|[()（）·]/g, '')
const valueOf = (number) => Number(number.replaceAll(',', ''))
const amounts = (line) => [...line.matchAll(amount)].map((m) => valueOf(m[1]))
const won = (n) => `${n.toLocaleString('ko-KR')}원`
const unique = (values) => [...new Set(values)]

// Only the amount column is additive. Prices, headcounts and calculations can share the row.
function budgetTable(rows, summary) {
  const index = rows[0].findLastIndex((v) => amountColumn.test(clean(v)))
  if (index < 1) {
    return
  }
  const items = []
  let complete = true
  for (const row of rows.slice(1)) {
    const label = clean(row.slice(0, index).join(''))
    const values = amounts(row[index] ?? '')
    if (/소계|중계/.test(label) || row.every((v) => /^[-: ]*$/.test(v))) {
      continue
    }
    if (row.slice(0, index).some((v) => totalLabel.test(clean(v)))) {
      if (values.length === 1) {
        summary.totals.push(values[0])
      }
      break
    }
    if (values.length === 1) {
      items.push(values[0])
      const name = row.slice(0, index).find((v) => /[가-힣]/.test(v) && !/\d/.test(v))
      if (name) {
        summary.items.push([clean(name), values[0]])
      }
    } else {
      complete = false
    }
  }
  if (complete && items.length) {
    summary.sums.push(items.reduce((sum, n) => sum + n, 0))
  }
}

// Match the label immediately before each amount, including an inline breakdown after a total.
function itemAmounts(line, summary) {
  if (!line.includes('원') || incidental.test(line)) {
    return
  }
  let start = 0
  for (const match of line.matchAll(/금([\d,]+)원(?:\(금[가-힣]+원\))?/g)) {
    const prefix = line.slice(start, match.index).replace(/^\s*(?:과|와|및)\s+/, '')
    start = match.index + match[0].length
    const label = /(?:^|[,，:：(+（/·])\s*([가-힣A-Za-z][가-힣A-Za-z \t]{0,23}?)\s*[:：]?\s*$/.exec(
      prefix
    )?.[1]
    if (!label || /^\s*(?:[×*xX~∼～]|씩|당)/.test(line.slice(start))) {
      continue
    }
    const key = clean(label).replace(/(?:은|는)$/, '')
    if (
      key &&
      !totalLabel.test(key) &&
      !budgetLabel.test(key) &&
      !/단가|(?:인|명|회|개|시간)당$/.test(key)
    ) {
      summary.items.push([key, valueOf(match[1])])
    }
  }
}

function fields(text, summary) {
  const entries = []
  let table = []
  function finish() {
    if (table.length) {
      budgetTable(table, summary)
      const [header, data] = table
      if (
        table.length === 2 &&
        header.filter(
          (v) => timeLabel.test(clean(v)) || placeLabel.test(clean(v)) || countLabel.test(clean(v))
        ).length >= 2
      ) {
        header.forEach((key, i) => entries.push([key, data[i] ?? '', true]))
      } else {
        for (const row of table) {
          if (row.length >= 2 && !row.slice(1).some((v) => amountColumn.test(clean(v)))) {
            entries.push([row[0], row.slice(1).join(' | '), true])
          }
        }
      }
      table = []
    }
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:\d{1,3}[.)]|[가-힣][.)]|[-•○□])\s+/, '')
    if (line.startsWith('|')) {
      const row = line
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((v) => v.trim())
      // A timetable and a budget can be adjacent without a blank paragraph.
      if (row.slice(1).some((v) => amountColumn.test(clean(v)))) {
        finish()
      }
      table.push(row)
      continue
    }
    finish()
    // Keep the first label intact: 면접 일시 is not the programme's 일시.
    const labeled = line.replace(
      /^([^:：]{1,24}[:：])(.*)$/,
      (_, prefix, rest) =>
        prefix +
        rest.replace(/(?:,\s*|\s+)(?=(?:일시|장소|기간|대상|인원|예산|합계|총액)\s*[:：])/g, ';')
    )
    for (const part of labeled.split(/\s*[;；]\s*/)) {
      itemAmounts(part, summary)
      const match =
        /^([^:：\d]{1,24})\s*[:：]\s*(.+)/.exec(part) ??
        /^([가-힣 ]{0,12}(?:장소|방문지|목적지|대상|인원))\s+(.+)/.exec(part) ??
        /^([가-힣 ]{1,18}?)\s+(\d.+|금\d.+)/.exec(part)
      entries.push(match ? [match[1], match[2]] : ['', part])
    }
  }
  finish()
  return entries
}

function scan(text, draft = false) {
  const summary = {
    dates: [],
    hours: [],
    places: [],
    counts: [],
    totals: [],
    budgets: [],
    items: [],
    sums: [],
    separate: false,
    uncertain: new Set()
  }
  const items = []
  for (const [name, value, table] of fields(text, summary)) {
    const key = clean(name)
    if (incidental.test(`${name} ${value}`)) {
      continue
    }
    const dates = value.match(date) ?? []
    const people = [...value.matchAll(headcount)].map((m) => valueOf(m[1]))
    const prices = amounts(value)
    if (dates.length && timeLabel.test(key)) {
      summary.dates.push(dates)
      const hours = /(\d\d:\d\d)\s*[~∼～–-]\s*(\d\d:\d\d)/.exec(value)
      if (hours) {
        summary.hours.push(`${hours[1]}~${hours[2]}`)
      }
    } else if (
      (!table && dates.length) ||
      /(?:\d+월\s*(?:첫|둘|셋|넷|초|중|말)|일정\s*미정)/.test(value)
    ) {
      summary.uncertain.add('날짜')
    }
    if (placeLabel.test(key)) {
      const place = value.split(/[|;/]/)[0].replace(/[.,\s]+$/, '')
      if (place && !/미정|추후|__|후보|또는|협의 중/.test(place)) {
        summary.places.push(place)
      } else {
        summary.uncertain.add('장소')
      }
    }
    const pupils = /전교생\s*[(（:：]?\s*([\d,]+)\s*명/.exec(`${name} ${value}`)
    if (pupils && !table && !countLabel.test(key)) {
      summary.counts.push({ people: [valueOf(pupils[1])] })
    } else if (people.length && countLabel.test(key)) {
      const total = /(?:총(?:원|인원)?|합계|모두)\s*[:：]?\s*([\d,]+)\s*명/.exec(value)
      const audience = pupils && /도우미/.test(value) ? [valueOf(pupils[1])] : people
      summary.counts.push({ people: audience, total: total ? valueOf(total[1]) : undefined })
    } else if (people.length && !table) {
      summary.uncertain.add('인원')
    }
    const namedTotal = /(?:총(?:액|계|금액|예산)?|합계|=)\s*[:：]?\s*금([\d,]+)원/.exec(value)
    if (prices.length && /별도|따로/.test(value)) {
      summary.separate = true
    }
    if (namedTotal) {
      summary.totals.push(valueOf(namedTotal[1]))
    } else if (prices.length && totalLabel.test(key)) {
      summary.totals.push(prices[0])
    } else if (
      (prices.length === 1 || (draft && prices.length > 1)) &&
      budgetLabel.test(key) &&
      !/당\s*금|단가/.test(value)
    ) {
      summary.budgets.push(prices[0])
    } else if (key && prices.length && !table && (prices.length === 1 || /[×*xX].*=/.test(value))) {
      const price = prices.at(-1)
      if (prices.length > 1) {
        summary.items.push([key, price])
      }
      if (/(?:비|료|대금|임차|수당)$/.test(key)) {
        items.push(price)
      }
    }
  }
  if (items.length > 1 && !summary.sums.length) {
    summary.sums.push(items.reduce((sum, n) => sum + n, 0))
  }
  return summary
}

// A new total must account for every stated part, without reusing a source amount.
function calculatedTotal(draft, written, prices, issues) {
  const claims = [...draft.totals, ...draft.budgets]
  if (draft.separate || claims.length !== 1 || written.length < 3) {
    return
  }
  const [total] = claims
  const remaining = [...prices]
  const parts = written.toSpliced(written.indexOf(total), 1)
  for (const part of parts) {
    const index = remaining.indexOf(part)
    if (index === -1) {
      return
    }
    remaining.splice(index, 1)
  }
  const sum = parts.reduce((value, part) => value + part, 0)
  if (total !== sum) {
    issues.add(`기안에 적은 항목을 더하면 ${won(sum)}입니다. 합계 ${won(total)}을 확인해 주세요.`)
    return
  }
  return `금액 ${won(total)}`
}

export function checkSummary(source, body, issues, questions) {
  const plan = scan(source)
  const draft = scan(body, true)
  const uncertain = new Set()
  let calculated
  const dates = new Set(body.match(date))
  const counts = new Set([...body.matchAll(headcount)].map((m) => valueOf(m[1])))
  function requireGroup(label, groups, present, describe) {
    const choices = unique(groups.map((values) => values.join('|')))
    if (choices.length === 1) {
      for (const key of unique(groups[0])) {
        if (!present(key)) {
          issues.add(`기안에 빠진 내용: ${describe(key)}`)
        }
      }
    } else if (choices.length > 1 || (!groups.length && plan.uncertain.has(label))) {
      uncertain.add(label)
    }
  }
  requireGroup(
    '날짜',
    plan.dates,
    (v) => dates.has(v),
    (v) => `행사 날짜 ${v}`
  )
  const hours = unique(plan.hours)
  if (hours.length === 1 && draft.hours.some((v) => v !== hours[0])) {
    issues.add(`행사 시각을 자료의 ${hours[0]}와 대조해 주세요.`)
  }
  // An explicit total and its full breakdown describe the same audience.
  const groups = plan.counts.map(({ people, total }) => {
    if (total && people.length >= 3 && people.reduce((sum, n) => sum + n, 0) === 2 * total) {
      return counts.has(total) ? [total] : people.filter((n) => n !== total)
    }
    return people
  })
  requireGroup(
    '인원',
    groups,
    (v) => counts.has(v),
    (v) => `대상 인원 ${v}명`
  )
  requireGroup(
    '장소',
    plan.places.map((p) => [p]),
    (v) => clean(body).includes(clean(v)),
    (v) => `장소 “${v}”`
  )
  for (const place of draft.places) {
    if (!plan.places.length) {
      uncertain.add('장소')
    } else if (!clean(source).includes(clean(place))) {
      issues.add(`자료에 없는 장소 “${place}”입니다.`)
    }
  }

  const totals = unique(plan.totals.length ? plan.totals : plan.separate ? [] : plan.budgets)
  for (const [name, value] of draft.items) {
    const known = unique(plan.items.filter(([key]) => key === name).map(([, n]) => n))
    if (known.length === 1 && known[0] !== value) {
      issues.add(`${name} 금액을 자료의 ${won(known[0])}과 대조해 주세요.`)
    }
  }
  const available = amounts(source)
  const prices = unique(available)
  const written = amounts(body)
  if (
    !totals.length &&
    prices.length === 1 &&
    plan.sums.length === 1 &&
    plan.sums[0] === prices[0]
  ) {
    totals.push(prices[0])
  }
  if (!totals.length) {
    calculated = calculatedTotal(draft, written, available, issues)
  }
  if (totals.length === 1) {
    const [total] = totals
    const claims = [...draft.totals, ...draft.budgets]
    if (!written.includes(total) || claims.some((v) => v !== total)) {
      issues.add(`자료의 합계 금액 ${won(total)}을 본문에 적어 주세요. 항목별 금액과 구별하세요.`)
    }
    if (plan.sums.length === 1 && plan.sums[0] !== total) {
      questions.add(
        `계획서의 항목을 더하면 ${won(plan.sums[0])}인데, 적힌 합계는 ${won(total)}입니다. 어느 금액이 맞나요?`
      )
    }
  } else if (
    !calculated &&
    !draft.separate &&
    (totals.length || prices.length > 1 || (prices.length && !written.length))
  ) {
    uncertain.add('합계 금액')
  }
  for (const key of uncertain) {
    if (key === '장소') {
      questions.add(
        draft.places.length
          ? `장소를 ‘${draft.places.join(', ')}’로 적었습니다. 맞는지 봐 주세요.`
          : '행사를 어디에서 진행하나요?'
      )
    } else if (key === '인원') {
      const count =
        /(?:대상|인원|참여|참가)\s*[:：]\s*([^\n]+)/.exec(body)?.[1] ??
        body.match(headcount)?.join(', ')
      questions.add(
        count
          ? `대상 인원은 ${count}으로 적었습니다. 맞는지 봐 주세요.`
          : '이번 활동의 대상 인원은 몇 명인가요?'
      )
    } else if (key === '날짜') {
      const when =
        /(?:기간|일시|날짜|일자)\s*[:：]\s*([^\n]+)/.exec(body)?.[1] ?? [...dates].join('~')
      questions.add(
        when
          ? `일정은 ‘${when}’로 적었습니다. 맞는지 봐 주세요.`
          : '기안에 넣을 날짜를 알려 주세요.'
      )
    } else {
      const total = draft.totals[0] ?? draft.budgets[0]
      questions.add(
        total !== undefined
          ? `합계는 ${won(total)}으로 적었습니다. 맞는지 봐 주세요.`
          : '기안에 넣을 합계 금액을 알려 주세요.'
      )
    }
  }
  return calculated
}
