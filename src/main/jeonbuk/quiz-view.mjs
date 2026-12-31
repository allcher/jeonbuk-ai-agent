import { lessonHtml } from './lesson-html.mjs'

const style = `
*{box-sizing:border-box}
body{margin:0;background:#edf3fb;color:#132a50;font:600 28px/1.38 "Malgun Gothic",sans-serif;letter-spacing:-.025em}
button{font:inherit;letter-spacing:inherit;color:inherit;background:white;border:2px solid #c9daef;border-radius:18px;cursor:pointer}
button:enabled:hover{border-color:#2561d9;background:#e7f1ff}
button:focus-visible{outline:4px solid #1445b0;outline-offset:3px}
button:disabled{opacity:1;cursor:default}
main{max-width:1660px;min-height:100vh;margin:auto;padding:clamp(18px,3vh,38px) 3vw;display:flex;flex-direction:column;gap:16px}
header,.row,.identity,.answer,.next,.scores{display:flex;align-items:center;gap:14px}
header,.row{justify-content:space-between}
h1,h2,p{margin:0}
h1{font-size:30px;letter-spacing:-.045em}
.logo,.tag,.number,.score{display:inline-flex;align-items:center;justify-content:center;white-space:nowrap}
.logo{background:#1b57c7;color:white;font-size:21px;border-radius:13px;padding:10px 18px}
.tag,.score{font-size:23px;color:#174aae;background:#deebff;padding:8px 18px;border-radius:30px}
.track{height:8px;background:#d6e2f3;border-radius:6px}
.track span{display:block;background:#2562d9;height:100%;border-radius:6px}
.card{background:white;border:1px solid #d9e4f3;border-radius:28px;box-shadow:0 10px 32px #2039540a;padding:24px 32px;flex:1;display:flex;flex-direction:column;gap:16px;justify-content:center}
h2{font-size:var(--prompt,34px);line-height:1.35;overflow-wrap:anywhere;word-break:normal}
.choices,.board{display:grid;gap:14px}
.choices{grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:1fr}
.choice{display:flex;align-items:center;text-align:left;min-height:88px;padding:10px 18px;gap:16px;font-size:var(--choice,28px);overflow-wrap:anywhere}
.choice:last-child:nth-child(odd){grid-column:1/-1}
.number{font-size:24px;color:#2651a3;background:#edf3fc;border-radius:50%;flex:none;width:42px;height:42px}
.choice.good,.ok{background:#e7f6f0;border-color:#14826a;color:#095846}
.choice.bad,.no{background:#fff1e7;border-color:#c15a1e;color:#8d3916}
.choice.good .number,.choice.bad .number{color:inherit;background:transparent;width:auto}
.feedback{display:grid;align-content:center;gap:8px;padding:14px 22px;border-radius:18px;font-size:var(--body,28px);overflow-wrap:anywhere}
.answer{font-weight:800;flex-wrap:wrap}
.help{color:#445c7b;font-size:var(--body,28px)}
.next{justify-content:space-between;margin-top:auto}
.primary,.again{padding:12px 30px;font-size:var(--body,28px);font-weight:700;white-space:nowrap}
.primary,.primary:enabled:hover{background:#1c56c7;color:white;border-color:#1c56c7}
.primary:enabled:hover{background:#1242a3}
.frac,.mixed{display:inline-flex;vertical-align:middle;align-items:center;line-height:1.1;margin:0 .08em;letter-spacing:0}
.frac{flex-direction:column;min-width:.95em;font-size:max(24px,.91em);padding-block:.15em}
.frac span{padding:0 .13em .07em}
.frac span+span{border-top:.075em solid currentColor;align-self:stretch;text-align:center;padding:.07em .13em 0}
.mixed{gap:.09em}
.arena{display:grid;grid-template-columns:minmax(0,1.05fr) 1.25fr;align-items:center;gap:32px}
.board{grid-template-columns:repeat(var(--side),1fr);grid-template-rows:repeat(var(--side),minmax(62px,1fr));align-self:stretch;gap:12px}
.cell{font-size:clamp(34px,min(6.6vw,40vh / var(--side)),96px);line-height:1.05;color:#174aae;border-color:#a5bfe7;background:#f3f8ff;font-weight:800}
.taken{color:white;background:var(--team);border-color:var(--team)}
.line{outline:4px solid #e9af1b;outline-offset:-7px}
.locked{color:#50617a;background:#edf1f6}
.panel{display:grid;gap:20px;align-content:center;word-break:keep-all;min-width:0}
.panel .team{font-size:clamp(26px,2.2vw,40px)}
.panel .primary,.panel .again{padding-inline:20px}
.prompt h2{min-width:0}
.choice{min-height:max(80px,2.35em)}
.number{font-size:max(24px,.83em);width:1.6em;height:1.6em}
.large .cell{font-size:clamp(36px,min(7.5vw,46vh / var(--side)),110px)}
.enlarged .cell{font-size:clamp(38px,min(8.5vw,52vh / var(--side)),124px)}
.scores{flex-wrap:wrap;gap:10px}
.team{padding:9px 14px;border:2px solid var(--team);border-radius:14px;font-size:var(--choice,28px);color:var(--team)}
.current{background:var(--team);color:white}
.large{--body:32px;--choice:32px;--prompt:39px}
.large h1{font-size:34px}
.tag{align-self:flex-start;justify-self:start}
.prompt{display:flex;align-items:center;gap:20px}
.prompt .tag{align-self:center}
.math{min-width:0}
.result{text-align:center;align-items:center;gap:32px}
.result strong{color:#174aae;font-size:64px}
.result .tag{align-self:center}
@media(max-height:820px){main{gap:10px;padding-block:14px}.card{gap:12px;padding:16px 28px}.choices{gap:10px}.feedback{padding:8px 18px;gap:4px}.panel{gap:14px}.tag{padding:5px 16px}.choice{min-height:78px;padding:7px 14px}.primary,.again{padding-block:8px}}
@media(max-width:1100px){.arena{grid-template-columns:1fr}.choices{grid-template-columns:1fr}header,.row,.identity,.next{flex-wrap:wrap}}
`

function play() {
  const data = JSON.parse(document.getElementById('school-quiz').textContent)
  const { size, teams, items } = data
  const board = data.mode === 'board'
  const root = document.querySelector('main')
  const symbols = ['●', '▲', '■', '◆']
  const colors = ['#194fbb', '#a93a19', '#14705f', '#7541a3']
  const teamName = (i) => `${symbols[i]} ${i + 1}모둠`
  document.title = data.title
  if (data.large) {
    root.className = 'large'
  }
  if (data.enlarged) {
    root.classList.add('enlarged')
  }
  let checking = false
  function fits() {
    return (
      document.documentElement.scrollHeight <= innerHeight + 1 &&
      document.documentElement.scrollWidth <= innerWidth + 1 &&
      [...root.querySelectorAll('button,h2,.feedback,.math,.panel,.prompt')].every(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
      )
    )
  }
  function fit() {
    const apply = (n) => {
      root.style.setProperty('--body', `${n}px`)
      root.style.setProperty('--choice', `${n}px`)
      root.style.setProperty('--prompt', `${Math.round(n * 1.21)}px`)
    }
    let low = data.large ? 32 : 28
    if (checking) {
      apply(low)
      return
    }
    let high = Math.max(
      low,
      Math.round(
        Math.min(innerWidth / 1366, innerHeight / 768) * (data.enlarged ? 54 : data.large ? 46 : 40)
      )
    )
    while (low < high) {
      const test = Math.ceil((low + high) / 2)
      apply(test)
      if (fits()) {
        low = test
      } else {
        high = test - 1
      }
    }
    apply(low)
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag)
    el.className = cls
    if (text !== undefined) {
      el.textContent = text
    }
    return el
  }
  function group(cls, ...children) {
    const el = node('div', cls)
    el.append(...children)
    return el
  }
  function button(cls, label, act) {
    const el = node('button', cls, label)
    el.onclick = act
    return el
  }
  function math(text) {
    const el = node('span', 'math')
    const pattern = /(?:(\d+) )?(\d+)\/(\d+)/g
    let start = 0
    for (const match of text.matchAll(pattern)) {
      el.append(text.slice(start, match.index))
      const [whole, integer, top, bottom] = match
      const f = node('span', 'frac')
      f.append(node('span', '', top), node('span', '', bottom))
      f.setAttribute('aria-label', `${bottom}분의 ${top}`)
      if (integer) {
        const mixed = node('span', 'mixed', integer)
        mixed.append(f)
        el.append(mixed)
      } else {
        el.append(f)
      }
      start = match.index + whole.length
    }
    el.append(text.slice(start))
    return el
  }
  function shuffle(values) {
    const a = values.slice()
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  const quota = Math.floor((size * size) / teams)
  const canLine = quota >= size
  let deck, score, turn, cells, numbers, round, used, lines, positions
  function finished() {
    const count = cells.filter((c) => c !== null).length
    return count === quota * teams || (lines.size > 0 && count % teams === 0)
  }
  function refill() {
    deck = shuffle(items).map((q) => {
      const length = q.wrong.length + 1
      if (!positions[length]?.length) {
        positions[length] = shuffle(Array.from({ length }, (_, i) => i))
      }
      const right = positions[length].pop()
      const options = shuffle(q.wrong)
      options.splice(right, 0, q.answer)
      return { q, options, right }
    })
  }
  function head(info, stats) {
    const header = node('header', '')
    header.append(
      group(
        'identity',
        node('span', 'logo', board ? '모둠 빙고' : '퀴즈'),
        node('h1', '', data.title)
      ),
      node('span', 'score', stats)
    )
    const track = node('div', 'track')
    const bar = node('span', '')
    bar.style.width = `${
      100 * (board ? cells.filter((i) => i !== null).length / (size * size) : used / items.length)
    }%`
    track.append(bar)
    root.replaceChildren(header, track)
    const card = group('card', node('div', 'tag', info))
    root.append(card)
    return card
  }
  function ask(cell) {
    if (!deck.length) {
      refill()
    }
    const { q, options, right } = deck.shift()
    used++
    const card = head(
      board ? `${teamName(turn)} 차례 · ${numbers[cell]}번 칸` : `문제 ${used} / ${items.length}`,
      board ? `${round}판 · ${used}번째 도전` : `맞힌 문제 ${score}개`
    )
    const title = node('h2', '')
    const compact = (text) => text.replace(/\s+/g, '').replaceAll('−', '-')
    if (q.expression && !compact(q.question).includes(compact(q.expression))) {
      title.append(math(q.expression), '   ·   ')
    }
    title.append(math(q.question))
    const list = group('choices')
    const notice = group('feedback help', '보기를 하나 골라 주세요.')
    const foot = group('next')
    card.append(group('prompt', card.firstChild, title), list, notice, foot)
    options.forEach((value, i) => {
      const option = button('choice', '', () => answer(i))
      option.append(node('span', 'number', i + 1), math(value))
      list.append(option)
    })
    fit()
    function answer(pick) {
      if (list.children[0].disabled) {
        return
      }
      const ok = pick === right
      for (const [i, option] of Array.from(list.children).entries()) {
        option.disabled = true
        if (i === right || i === pick) {
          option.classList.add(i === right ? 'good' : 'bad')
          option.firstChild.textContent = (i === right ? '○ ' : '✕ ') + (i + 1)
        }
      }
      if (board) {
        cells[cell] = ok ? turn : -1
        const row = ok && canLine && line(cell)
        if (row) {
          lines.set(turn, row)
        }
      } else if (ok) {
        score++
        root.querySelector('.score').textContent = `맞힌 문제 ${score}개`
      }
      notice.className = `feedback ${ok ? 'ok' : 'no'}`
      notice.replaceChildren(
        group(
          'answer',
          node('span', '', ok ? '○ 정답입니다' : '✕ 오답입니다'),
          node('span', '', `정답은 ${right + 1}번`),
          math(q.answer)
        ),
        math(q.reason)
      )
      const finish = board ? finished() : !deck.length
      const label = board
        ? ok
          ? `${teamName(turn)}이 이 칸을 차지했습니다.`
          : '이 칸은 닫힙니다.'
        : `현재 점수 ${score} / ${items.length}`
      foot.append(
        node('span', 'help', label),
        button('primary', finish ? '결과 보기' : board ? '다음 모둠' : '다음 문제', () => {
          if (board) {
            if (!finish) {
              turn = (turn + 1) % teams
            }
            grid()
          } else if (finish) {
            result()
          } else {
            ask()
          }
        })
      )
      fit()
    }
  }
  function line(index) {
    const x = index % size,
      y = Math.floor(index / size)
    const indexes = Array.from({ length: size }, (_, i) => i)
    return [
      indexes.map((i) => y * size + i),
      indexes.map((i) => x + size * i),
      indexes.map((i) => i * (size + 1)),
      indexes.map((i) => (size - 1) * (i + 1))
    ].find((row) => row.every((i) => cells[i] === turn))
  }
  function grid() {
    const finish = finished()
    const points = symbols.slice(0, teams).map((_, t) => cells.filter((i) => i === t).length)
    const top = Math.max(...points)
    const leaders = lines.size
      ? [...lines.keys()]
      : points.flatMap((v, t) => (v === top ? [t] : []))
    const winner = finish && leaders.length === 1 ? leaders[0] : null
    const card = head(
      finish ? '판 결과' : `${round}판 · 칸 고르기`,
      `${size} × ${size} ${canLine ? '빙고' : '칸 대결'} · 문제 ${items.length}개`
    )
    card.classList.add('arena')
    const title = finish
      ? winner !== null
        ? `${teamName(winner)} 승리!`
        : lines.size
          ? '공동 승리!'
          : '무승부입니다'
      : `${teamName(turn)} 차례`
    const scores = group('scores')
    for (let t = 0; t < teams; t++) {
      const team = node(
        'span',
        `team${(finish ? (lines.size ? lines.has(t) : t === winner) : t === turn) ? ' current' : ''}`,
        `${teamName(t)} · ${points[t]}점`
      )
      team.style.setProperty('--team', colors[t])
      scores.append(team)
    }
    const panel = group(
      'panel',
      card.firstChild,
      node('h2', '', title),
      scores,
      node(
        'p',
        'help',
        finish
          ? lines.size
            ? `${leaders.map((t) => `${String(t + 1)}모둠`).join('·')}이 ${size}칸을 한 줄로 이었어요.`
            : winner === null
              ? '가장 높은 점수가 같아요.'
              : `가장 많은 ${top}칸을 얻은 모둠이 이겼어요.`
          : `모둠마다 최대 ${quota}번. 맞히면 1점과 칸을 얻고 틀리면 칸이 닫혀요.`
      ),
      node(
        'p',
        'help',
        finish
          ? '다음 판은 남은 문제부터 이어집니다.'
          : canLine
            ? '한 줄을 이으면 모두 같은 차례까지 풀고 줄을 만든 모둠이 이겨요. 줄이 없으면 최다 칸, 동점은 무승부예요.'
            : '줄을 잇지 않고 칸 수로 겨뤄요. 가장 많은 칸을 얻으면 승리, 동점은 무승부예요.'
      )
    )
    if (finish) {
      panel.append(
        group('scores', button('primary', '다음 판', newRound), button('again', '처음부터', start))
      )
    }
    const table = group('board')
    table.style.setProperty('--side', size)
    cells.forEach((owner, i) => {
      const el = button(
        'cell',
        owner === null ? numbers[i] : owner === -1 ? '✕' : symbols[owner],
        () => ask(i)
      )
      el.disabled = !!finish || owner !== null
      if (owner !== null) {
        el.classList.add(owner === -1 ? 'locked' : 'taken')
        if (owner >= 0) {
          el.style.setProperty('--team', colors[owner])
        }
        if (lines.get(owner)?.includes(i)) {
          el.classList.add('line')
        }
      }
      el.setAttribute(
        'aria-label',
        `${numbers[i]}번 칸${owner === null ? '' : owner < 0 ? ' 닫힘' : ` ${teamName(owner)}`}`
      )
      table.append(el)
    })
    card.append(panel, table)
    fit()
  }
  function newRound() {
    turn = round++ % teams
    cells = Array(size * size).fill(null)
    numbers = shuffle(cells.map((_, i) => i + 1))
    lines = new Map()
    grid()
  }
  function result() {
    const card = head('최종 점수', `총 ${items.length}문제`)
    card.classList.add('result')
    card.append(
      node('strong', '', `${score} / ${items.length}`),
      node('h2', '', '모든 문제를 풀었습니다.'),
      button('primary', '다시 풀기', start)
    )
    fit()
  }
  function start() {
    positions = {}
    used = score = round = 0
    refill()
    if (board) {
      newRound()
    } else {
      ask()
    }
  }
  start()
  window.addEventListener('resize', fit)
  window.checkQuizLayout = () => {
    checking = true
    if (board && !fits()) {
      return '판 제목'
    }
    for (const [i, q] of items.entries()) {
      const options = [q.answer, ...q.wrong]
      for (const right of [0, 2]) {
        used = items.length - 1
        const order = options.slice(1)
        order.splice(right, 0, q.answer)
        deck = [{ q, options: order, right }]
        ask(0)
        root.querySelectorAll('.choice')[right === 0 ? 1 : 2].click()
        if (!fits()) {
          return `${i + 1}번 문제`
        }
      }
    }
    return ''
  }
}

export function quizPage(data) {
  return lessonHtml(
    `<meta name="viewport" content="width=device-width, initial-scale=1"><html lang="ko"><title>수업 활동</title><style>${
      style
    }</style><body><main></main>${data}<script>(${play.toString()})()</script></body></html>`
  )
}
