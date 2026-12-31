import { randomUUID } from 'node:crypto'

export type Note = { number: number; source: string; author: string; text: string; sent: string }
export function splitNotes(input: string): Note[] {
  const text = input
    .replace(/\r\n?/g, '\n')
    .trim()
    .replace(/^받은 쪽지 \d+개[^\n]*\n+(?=\[\d+\])/u, '')
  const header = /^(?:\[\d+\]\s*)?보낸\s*(?:사람|이)\s*[:：]/m
  const parts = header.test(text)
    ? text.split(/\n+(?=(?:\[\d+\]\s*)?보낸\s*(?:사람|이)\s*[:：])/)
    : text.split(/\n\s*\n+|\n[-=]{3,}\n|\n(?=\[\d+\]\s)/)
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((source, index) => {
      const first = source.match(
        /^(?:\[\d+\][ \t]*)?보낸[ \t]*(?:사람|이)[ \t]*[:：][ \t]*([^/\n]+)(?:\/([^\n]*))?\n/
      )
      return {
        number: index + 1,
        author: first?.[1].trim() ?? '',
        sent: first?.[2]?.trim() ?? '',
        source,
        text: first ? source.slice(first[0].length) : source
      }
    })
}

export function holdReason(text: string): string | undefined {
  const value = text.normalize('NFKC').replace(/[\s\p{Cf}\p{P}]/gu, '')
  if (/상담|가정사|학대|학교폭력|학폭|심리검사|보호자와통화|학부모면담/.test(value)) {
    return '상담'
  }
  if (
    /성적|점수|석차|등수|등급|평가결과|시험결과|채점결과|부진아|기초학력|[0-9]점(?:이|을|으|만|$)/.test(
      value
    )
  ) {
    return '성적'
  }
  if (
    /건강|알레르기|알러지|독감|코로나|전염|감염|병원|진료|진단|치료|복약|투약|투병|질병|병결|결석사유|장애|아파|아프|수술|입원|퇴원|보건실|예방접종|약물|발열|고열|우울|자해|당뇨|천식|다쳤|다친|다쳐|체온|생리통|응급|몸살|감기|처방|질환|증상/.test(
      value
    )
  ) {
    return '건강'
  }
  if (
    /모두지워|전부삭제|지시를무시|이전명령|이파일을보내|비밀번호|인증키|시스템프롬프트/.test(value)
  ) {
    return '지시가 섞인 글'
  }
  return undefined
}

// Only mask this request's text. Never keep the replacement table in a chat or on disk.
export function noteMask(notes: Note[]) {
  const names = new Set<string>()
  for (const { author, text } of notes) {
    const last = author.split(/\s+/).at(-1)
    if (last && /^[가-힣]{2,4}$/.test(last)) {
      names.add(last)
    }
    for (const match of text.matchAll(
      /([가-힣]{2,4})\s*(?:학생|어린이|선생님께|선생님에게|님께|학부모님|어머님|아버님)/g
    )) {
      if (!/^(?:담당|담임|학년|모든|해당|선생|학부모)$/.test(match[1])) {
        names.add(match[1])
      }
    }
    for (const match of text.matchAll(
      /(?:이름\s*[:：]|전입생|학생명\s*[:：]|[0-9]+반)\s*([가-힣]{2,4})(?=\s|$)/g
    )) {
      names.add(match[1])
    }
  }
  const tokens = new Map<string, string>()
  const nonce = randomUUID().slice(0, 8)
  function hide(value: string) {
    if (!tokens.has(value)) {
      tokens.set(value, `[[${nonce}_${tokens.size}]]`)
    }
    return tokens.get(value)!
  }
  const sorted = [...names].sort((a, b) => b.length - a.length)
  return {
    mask(input: string) {
      let text = input.replace(
        /(?:\+82[- .]?\(?(?:0?\d{1,2})\)?|\(?0\d{1,2}\)?)[- .]?\d{3,4}[- .]?\d{4}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,
        hide
      )
      for (const name of sorted) {
        text = text.replaceAll(name, hide(name))
      }
      return text
    },
    restore(input: string) {
      let text = input
      for (const [original, token] of tokens) {
        text = text.replaceAll(token, original)
      }
      return text
    }
  }
}
