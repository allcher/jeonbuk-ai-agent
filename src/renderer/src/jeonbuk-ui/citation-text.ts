const named = /(?:파일|종이|[（(][^（）()\n]{1,150})\s*\d+\s*쪽/
const bare = /[（(]\s*\d{1,4}[\d\s쪽,·~∼～–-]*쪽\s*[)）][\s.。*_|]*$/gm

// A lone '(2쪽)' after saving a file is a length. A source comes with its file name or repeats.
export function citesPages(text: string): boolean {
  if (named.test(text) || /^[\s>#*_-]*근거\s*[*_]*\s*[:：]/m.test(text)) {
    return true
  }
  const count = text.match(bare)?.length ?? 0
  return count > 1 || (count === 1 && /\.(?:pdf|hwp)(?![a-z])/i.test(text))
}
