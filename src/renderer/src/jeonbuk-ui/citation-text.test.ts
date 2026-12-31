import { expect, it } from 'vitest'
import { citesPages } from './citation-text'

it.each([
  ['근거: 운영계획.pdf\n- 보고서 6부 (19쪽)', true],
  ['- 보고서 6부 (19쪽)\n- 감점 네 가지 (16쪽, 41쪽)', true],
  ['운영계획.pdf를 읽었습니다.\n보고서는 6부입니다. (19쪽)', true],
  ['- 보고서 6부 (운영계획.pdf 파일 19쪽, 종이 17쪽)', true],
  ['- 보고서 6부 (운영계획 19쪽)', true],
  ['활동지.hwpx를 저장했습니다. (2쪽)', false],
  ['발표 자료를 여덟 쪽으로 만들었습니다.', false]
])('%s', (text, expected) => {
  expect(citesPages(text)).toBe(expected)
})
