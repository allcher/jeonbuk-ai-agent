import { lessonHtml } from './lesson-html.mjs'

const marker = '<script type="application/json" id="school-slides">'
const diagrams = { cycle: '순환', steps: '차례', compare: '견주기' }

function validate(input) {
  function text(value, name, max) {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      !value.isWellFormed() ||
      value.trim().length > max ||
      /[\p{Cc}\p{Cf}\p{Extended_Pictographic}]/u.test(value)
    ) {
      throw new Error(`발표 ${name} 부분을 이모지 없이 ${max}자 안의 한 줄로 채워 주세요.`)
    }
    return value.trim()
  }
  if (
    !Array.isArray(input.pages) ||
    input.pages.length < 1 ||
    input.pages.length > 20 ||
    input.pages.length !== input.count
  ) {
    throw new Error('발표는 1~20쪽입니다. 요청한 쪽수와 실제 페이지 수를 맞춰 주세요.')
  }
  const pages = input.pages.map((page, i) => {
    const id = `${i + 1}쪽`
    const kind = page?.diagram
    const names = page?.labels
    const min = kind === 'cycle' ? 3 : 2
    const max = kind === 'compare' ? 3 : 6
    if (
      typeof kind !== 'string' ||
      !Object.hasOwn(diagrams, kind) ||
      !Array.isArray(names) ||
      names.length < min ||
      names.length > max
    ) {
      throw new Error(
        `발표 ${id}에 순환 3~6개, 차례 2~6개, 견주기 2~3개 중 한 가지 그림의 이름표를 넣어 주세요.`
      )
    }
    const labels = names.map((s) => text(s, `${id} 이름표`, 8))
    if (new Set(labels).size !== labels.length) {
      throw new Error(
        `발표 ${id}에서 중복된 이름표를 빼 주세요. 순환은 마지막부터 처음까지 자동으로 연결합니다.`
      )
    }
    return {
      title: text(page.title, `${id} 제목`, 27),
      text: text(page.text, `${id} 본문`, 90),
      diagram: kind,
      labels
    }
  })
  return { mode: 'slides', title: text(input.title, '자료 제목', 24), count: pages.length, pages }
}

export function readSlides(html) {
  const start = html.indexOf(marker)
  if (start === -1) {
    return null
  }
  try {
    return validate(JSON.parse(html.slice(start + marker.length, html.indexOf('</script>', start))))
  } catch {
    throw new Error('발표 내용을 읽을 수 없습니다. 원본 파일을 확인해 주세요.')
  }
}
export function slideSummary(html) {
  const data = readSlides(html)
  return data.pages
    .map(
      (p, i) => `${i + 1}쪽 ${p.title}\n${p.text}\n${diagrams[p.diagram]} · ${p.labels.join(' / ')}`
    )
    .join('\n\n')
}
const style = `
*{box-sizing:border-box}
body{margin:0;background:#edf3fb;color:#132a50;font:600 clamp(28px,2.55vw,52px)/1.36 "Malgun Gothic",sans-serif;letter-spacing:-.025em}
main{height:100vh;display:grid;grid-template-rows:auto 1fr auto;padding:2.4vh 4vw;gap:1.7vh}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:24px}
header{color:#194fa8;font-size:clamp(24px,2vw,38px)}
article{display:grid;grid-template-rows:auto auto minmax(0,1fr);background:white;border:1px solid #cfdef5;border-radius:28px;padding:2vh 3vw;gap:1vh}
h1,p{margin:0;overflow-wrap:anywhere}
h1{font-size:1.45em;letter-spacing:-.05em;line-height:1.25}
svg{display:block;width:100%;height:100%;min-height:0}
text{font-weight:700;letter-spacing:-.04em;text-anchor:middle;dominant-baseline:central}
button{font:inherit;font-size:.86em;border:2px solid #b4c9e7;background:white;color:#174da2;border-radius:15px;padding:.28em .9em;cursor:pointer}
button:disabled{opacity:.55;cursor:default}
button:last-child{background:#1b57c7;color:white;border-color:#1b57c7}
button:focus-visible{outline:4px solid #19458c;outline-offset:4px}
progress{min-width:0;flex:1;max-width:46vw;height:.4em;accent-color:#1b57c7}
`

function show() {
  const $ = (selector) => document.querySelector(selector)
  const data = JSON.parse($('#school-slides').textContent)
  const svg = $('svg')
  const prev = $('#back'),
    next = $('#next')
  let at = 0
  function draw(tag, attrs, text) {
    const el = document.createElementNS(svg.namespaceURI, tag)
    for (const [name, val] of Object.entries(attrs)) {
      el.setAttribute(name, val)
    }
    if (text !== undefined) {
      el.textContent = text
    }
    svg.append(el)
    return el
  }
  function render(i) {
    at = i
    const { title, text, diagram, labels } = data.pages[i]
    const cycle = diagram === 'cycle'
    const compare = diagram === 'compare'
    const count = labels.length
    const type = cycle ? '순환' : compare ? '견주기' : '차례'
    $('h1').textContent = title
    $('p').textContent = text
    $('#page').textContent = `${i + 1} / ${data.count}쪽`
    $('progress').max = data.count
    $('progress').value = i + 1
    prev.disabled = i === 0
    next.textContent = i === data.count - 1 ? '처음으로' : '다음 쪽'
    svg.replaceChildren()
    svg.setAttribute(
      'aria-label',
      `${type} 그림. ${labels.join(compare ? ', ' : ' 다음 ')}${cycle ? ` 다음 ${labels[0]}` : ''}`
    )
    const positions = labels.map((_, j) => {
      if (cycle) {
        const angle = (2 * Math.PI * j) / count - Math.PI / 2
        return [650 + 456 * Math.cos(angle), 220 + 151 * Math.sin(angle)]
      }
      if (count <= 3) {
        return [650 + (j - (count - 1) / 2) * (count === 2 ? 600 : 445), 220]
      }
      const n = Math.ceil(count / 2)
      return [650 + ((j < n ? j : 2 * n - j - 1) - (n - 1) / 2) * 437, j < n ? 105 : 335]
    })
    const w = cycle ? 280 : count === 2 ? 410 : 340
    const h = cycle ? 108 : count <= 3 ? 180 : 138
    const ink = '#174da2'
    for (let j = 0; j < (cycle ? count : count - 1); j++) {
      const [x, y] = positions[j],
        [tx, ty] = positions[(j + 1) % count]
      if (compare) {
        draw('text', { x: (x + tx) / 2, y, 'font-size': 34, fill: ink }, '비교')
        continue
      }
      const angle = Math.atan2(ty - y, tx - x)
      const dx = Math.cos(angle),
        dy = Math.sin(angle)
      const offset = Math.min(w / 2 / Math.abs(dx), h / 2 / Math.abs(dy)) + 6
      const ex = tx - offset * dx,
        ey = ty - offset * dy
      draw('line', {
        x1: x + offset * dx,
        y1: y + offset * dy,
        x2: ex - 12 * dx,
        y2: ey - 12 * dy,
        stroke: ink,
        'stroke-width': 7
      })
      draw('polygon', {
        points: '0,0 -19,-12 -19,12',
        fill: ink,
        transform: `translate(${ex} ${ey}) rotate(${(angle * 180) / Math.PI})`
      })
    }
    if (cycle) {
      draw('text', { x: 650, y: 220, 'font-size': 37, fill: ink }, '계속 순환')
    }
    labels.forEach((label, j) => {
      const [x, y] = positions[j]
      draw('rect', {
        x: x - w / 2,
        y: y - h / 2,
        width: w,
        height: h,
        rx: 21,
        fill: '#edf4ff',
        stroke: '#8aafe7',
        'stroke-width': 3
      })
      draw(
        'text',
        { x, y: y - h * 0.23, fill: ink, 'font-size': cycle ? 26 : 30 },
        compare ? String.fromCharCode(65 + j) : `${j + 1}단계`
      )
      const t = draw(
        'text',
        { x, y: y + h * 0.14, fill: '#112d55', 'font-size': Math.min(50, (w - 24) / label.length) },
        label
      )
      t.setAttribute('data-label', j)
    })
    const main = $('main')
    main.style.removeProperty('font-size')
    let font = Number.parseFloat(getComputedStyle(main).fontSize)
    while (font > 28 && (svg.clientHeight < 340 || main.scrollHeight > innerHeight)) {
      font = Math.max(28, font - 2)
      main.style.fontSize = `${font}px`
    }
  }
  document.title = data.title
  $('#topic').textContent = data.title
  prev.onclick = () => render(Math.max(0, at - 1))
  next.onclick = () => render((at + 1) % data.count)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      next.click()
    }
    if (e.key === 'ArrowLeft') {
      prev.click()
    }
  })
  window.addEventListener('resize', () => render(at))
  render(0)
  window.checkQuizLayout = () => {
    for (let i = 0; i < data.count; i++) {
      render(i)
      if (
        $('main').scrollHeight > innerHeight + 1 ||
        document.documentElement.scrollWidth > innerWidth + 1 ||
        [...svg.querySelectorAll('[data-label]')].some(
          (t) =>
            t.getBoundingClientRect().height < 25 ||
            t.getComputedTextLength() >
              t.previousElementSibling.previousElementSibling.width.baseVal.value - 8
        )
      ) {
        return `${i + 1}쪽`
      }
    }
    return ''
  }
}

export function makeSlides(input, old) {
  if (typeof input.name !== 'string' || !input.name.toLowerCase().endsWith('.html')) {
    throw new Error('발표 이름 끝에 .html을 붙여 주세요.')
  }
  if (old !== undefined && !readSlides(old)) {
    throw new Error('발표 틀로 만든 자료가 아닙니다. 새 이름으로 저장하세요.')
  }
  const data = validate(input)
  const json = JSON.stringify(data).replaceAll('<', '\\u003c')
  const html =
    lessonHtml(`<meta name="viewport" content="width=device-width, initial-scale=1"><html lang="ko"><title>수업 발표</title><style>${style}</style><body><main>
 <header><span id="topic"></span><span id="page"></span></header>
 <article><h1></h1><p></p><svg role="img" viewBox="0 0 1300 440"></svg></article>
 <footer><button id="back">이전 쪽</button><progress></progress><button id="next"></button></footer>
 </main>${marker}${json}</script><script>(${show.toString()})()</script></body></html>`)
  return { data, html }
}
