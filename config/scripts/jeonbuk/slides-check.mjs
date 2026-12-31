import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { makeSlides, readSlides } from '../../../src/main/jeonbuk/slides.mjs'

assert.equal(process.env.ORCA_BACKGROUND_LAUNCH, '1')
const pages = [
  ['cycle', '증발 응결 강수 흐름'],
  ['steps', '씨앗 싹 꽃 열매'],
  ['compare', '눈 비'],
  ['cycle', '가 나 다 라 마 바'],
  ['steps', '시작 다음 끝']
].map(([diagram, names], i) => ({
  title: '관계를 살펴봐요',
  text:
    i === 0
      ? '물이 증발해 수증기가 되고, 수증기가 응결해 구름이 생겨요. 비로 내린 물이 강이나 바다로 흘러가요.'
      : '앞뒤 이름을 소리 내어 말하고 서로 어떤 관계인지 이야기해 봅시다.',
  diagram,
  labels: names.split(' ')
}))
const sample = { name: '학습.html', count: 5, title: '그림으로 정리하기', pages }
for (const input of [
  { ...sample, count: 4 },
  { ...sample, name: '표.csv' },
  ...[
    { text: '' },
    { diagram: 'none' },
    { labels: ['물', '물', '비'] },
    { labels: ['너무 긴 이름표입니다', '가', '나'] },
    { labels: ['가', '나'] }
  ].map((p) => ({ ...sample, count: 1, pages: [{ ...pages[0], ...p }] }))
]) {
  assert.throws(() => makeSlides(input), /발표/)
}
const { html } = makeSlides(sample)
assert.deepEqual(readSlides(html).pages, pages)
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.QUIZ_CHROMIUM,
  args: ['--renderer-process-limit=2']
})
try {
  const tab = await browser.newPage({ offline: true })
  const issues = []
  tab.on('pageerror', (e) => issues.push(e.message))
  tab.on('request', (r) => issues.push(r.url()))
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080]
  ]) {
    await tab.setViewportSize({ width, height })
    await tab.setContent(html)
    assert.equal(await tab.evaluate(() => window.checkQuizLayout()), '')
    await tab.setContent(html)
    for (const [i, p] of pages.entries()) {
      assert.deepEqual(await tab.locator('[data-label]').allTextContents(), p.labels)
      assert.equal(await tab.locator('polygon').count(), [4, 3, 0, 6, 2][i])
      assert.equal(await tab.locator('#page').textContent(), `${String(i + 1)} / 5쪽`)
      assert.ok(await tab.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1))
      await tab.keyboard.press('ArrowRight')
    }
    assert.equal(await tab.locator('#page').textContent(), '1 / 5쪽')
    await tab.locator('#next').click()
    await tab.keyboard.press('ArrowLeft')
    assert.equal(await tab.locator('#page').textContent(), '1 / 5쪽')
  }
  assert.deepEqual(issues, [])
  console.log('두 화면에서 순환·차례·견주기 그림 5개, 쪽 이동, 잘못된 요청 7개 통과')
} finally {
  await browser.close()
}
