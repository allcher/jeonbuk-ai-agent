/**
 * Finds the clauses of a report that say how something was counted, what was left out and what
 * nobody knows yet, and tells which of them a rewritten report no longer says.
 *
 * Words alone cannot tell a shorter wording from a lost fact, because one report uses the same
 * words everywhere. So a single sentence has to hold a clause: its words close together, its rare
 * words above all, everything it names side by side, and the same yes or no.
 */

const all = Array.from({ length: 11172 }, (_, i) => String.fromCharCode(0xac00 + i))
/** The syllables with one of these final sounds and, when given, one of these vowels. */
const syllables = (finals, vowels) =>
  `[${all
    .filter((_, i) => finals.includes(i % 28) && (!vowels || vowels.includes(((i % 588) / 28) | 0)))
    .join('')}]`
const [open, n, l] = [[0], [4], [8]]
// The endings that join two statements. What follows starts a new one.
const joints = [
  // -고, but not 라고, 다고 or nouns such as 보고, 안전사고, 광고
  '[가-힣](?<![라다자냐]|(?<![가-힣])(?:보|말|그리|신|참|원|권|예|최|금)|사|창|경|광)고',
  '[가-힣](?<!(?:대|관|의|통|위)하)며',
  '[가-힣](?<!(?<![가-힣])하)지만',
  '[가-힣]거니와',
  // -(으)나, 아니나: a bare 나 may be 이나 or a noun
  '(?:으|아니|못하)나',
  // -는데, 아닌데, 다른데, but not 가운데, 군데
  `${syllables(n)}(?<!운|군|그런|이런)데(?:도|다가?)?`,
  // -아서, -어서, -해서, 아니라서, but not 에서, 따라서 or nouns such as 교과서, 사서, 가서
  `${syllables(open, [0, 1, 4, 6, 9, 14])}(?<!(?:대|관|의|통|위)해|따라|혼자|교과|안내|평가|소개|참가|조사|검사|(?<![가-힣])[가나사서와자])서`,
  '[가-힣](?<!그러)므로',
  '[가-힣]니까',
  '(?:으|아니|[가-힣](?<!어머|주머)(?:하|되)|[가-힣]이)니',
  '[가-힣]기 때문에',
  '[않없었았였했됐렸졌셌쟀뺐썼쳤봤]기에',
  '(?<!뿐|뿐만) 아니라',
  `${syllables(l)}뿐더러`,
  `${syllables(l)} 뿐(?= (?!아니|만))`,
  '(?:하|었|았|였|세|치)되',
  '계획이나|예정이나',
  `${syllables(n)}(?<![번간년분반전문판선단원안]) (?:뒤|다음)`
]
const ending = new RegExp(`(?<=${joints.join('|')}),?\\s+`, 'u')
const sentenceEnd = /(?<=[가-힣)）])\.\s*(?=\S)/u

// Words reports use for each other. Each group counts as one word.
const same = [
  [
    '쓰다',
    /^(?:쓰|쓴|써|썼|쓸|씀|적(?:[는은을었어고히힌혀거]|$)|기록(?:하|했|한|할|함|되|된)|표시|기입)/u
  ],
  [
    '보다',
    /^(?:살피|살핀|살펴|살폈|살필|살핌|확인|관찰|조사|검토|점검|보(?:[고았면며아는되니므]|$)|본(?!문)|봤|볼)/u
  ],
  [
    '세다',
    /^(?:세(?:[었는지어고며되니므]|면(?!대)|기)|셌|센(?!터)|셀|셈|헤아|집계|계산|산정|합산|치(?:[지고며면되니므]|$)|친(?!구)|쳤)/u
  ],
  ['빼다', /^(?:빼|뺐|뺀|뺄|뺌|빠[졌져진짐]|제외|무효)/u],
  ['재다', /^(?:재(?:[었는지어고며면되니므]|$)|쟀|잰|잴|측정)/u],
  ['견주다', /^(?:견주|견준|견줄|견줬|견줘|비교|대조)/u],
  ['까닭', /^(?:까닭|이유|근거|원인)/u],
  ['효과', /^(?:효과|영향|작용|몫|덕분|덕)/u],
  ['말하다', /^(?:말하|말할|말한|말함|단정|장담|확신|주장)/u],
  ['가르다', /^(?:가리|가려|가린|가를|나누|나눠|나눌|떼|구분|구별|분리|판단)/u],
  ['겹치다', /^(?:겹|중복)/u],
  ['늘다', /^(?:늘(?!\s|$)|증가)/u],
  ['줄다', /^(?:줄(?:[었어인일임]|$)|감소)/u],
  ['학급', /^(?:학급|반(?:$|[은이을의에과도만]))/u],
  ['답하다', /^(?:답(?!답)|응답|대답)/u],
  ['묻다', /^(?:묻|물어|물었|물을|질문|문항)/u],
  ['다르다', /^(?:다르|다른|다를|달라|달랐|다름)/u],
  ['정하다', /^(?:정하|정한|정할|정해|결정)/u]
]
const acts = ['세다', '보다', '빼다', '재다', '겹치다']
// Words any sentence may hold; finding them says little.
const slight =
  /^(?:방법|방식|경우|정도|모습|부분|이번|결과|내용|말하다|정하다|점|만들|만든|생각|나중|다음|먼저|처음|전체|하나|이것|그것|무엇|누구|언제|어디|얼마|어떻|나[오올온왔와]|보이|대상|활동|따로|각각|다시|어느|아직|미처|남|조금|마음|나란)$/u
const empty =
  /^(?:것|수|때|등|및|또|또는|그리고|그래서|그런데|이|그|저|이런|그런|이렇|그렇|이렇게|그렇게|있|없|않|못|아니|안|하|되|위|데|대|대해|모두|다|더|약|즉|이와|별개|특히|서로|여기|따라|의해|필요|어렵|어려|힘들|모르|모른|알|두|둘|해|했|할|한|됨|된|될|함|번|명|개|쪽|들|씩)$/u
const digits = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 열: 10 }
const counted =
  /(?<![가-힣])(한|두|세|네|다섯|여섯|열)\s?(번|명|사람|곳|주|반|학급|장|가지|차례|달|학기)[가-힣]*/gu
const sino = /(?<![가-힣])([일이삼사오육칠팔구십])(?=학년|학기|월|차시)/gu
// In 적어 두었다 or 해 보았다 the second verb adds nothing of its own.
const helper =
  /(?<=[가-힣]*[어아여해려겨]\s)(?:두(?:[었고며는]|$)|놓|보(?:[았고려면니지아여는]|$)|본|볼|봤|주(?:[었고어는기면지]|$)|준|줄|줬|냈|낸)[가-힣]*/gu

const tails =
  /(?:이라는|이라고|이므로|으므로|라는|라고|에서는|에서도|에서만|에게는|으로는|으로도|에서|에게|에는|에도|으로|까지|부터|보다|마다|처럼|이나|들이|들은|들을|들의|들도|만의|만을|만이|와는|과는|거나|지만|으며|으면|므로|도록|려고|이며|은|는|이|가|을|를|의|에|로|와|과|도|만|나|들|던|고|며|면|지|기|게|아|어|자|려|다|음)$/u
const verbal =
  /(?<!이)[었았였했겠됐]|[하되](?:는|고|며|면|여|지|기|게|거나|던|려)|(?:고|며|으면|던|도록|려고|거나|지만|어서|아서|지)$|(?<!는)지[는도]$|[르이리기치키루우]는$/u

/** 걸린, 걸릴, 걸려 and 걸렸다 are all 걸리다. */
function bare(word) {
  const [, first, second] = /^([가-힣])([가-힣])/u.exec(word) ?? []
  const at = second ? second.charCodeAt(0) - 0xac00 : 0
  const [vowel, final] = [((at % 588) / 28) | 0, at % 28]
  const past = vowel === 6 && (!final || final === 20)
  return past || (vowel === 20 && (final === 4 || final === 8))
    ? [first + String.fromCharCode(0xac00 + at - final + (past ? 14 * 28 : 0))]
    : []
}

/** The word without its particles and endings, as the few keys it can be recognised by. */
function keysOf(word) {
  const group = same.find(([, form]) => form.test(word))
  if (group) {
    return [group[0]]
  }
  const short = /^(?![위대통의관못])([가-힣])(?:하|했|해|한|할|함)/u.exec(word)
  if (short) {
    return [`${short[1]}하`]
  }
  if (/^\d/.test(word)) {
    const amount = word.replace(/라(?:고|도|면|는|서).*$/u, '')
    return [/^\d+(?:\.\d+)?[^\d\s은는이가을를의에로와과도만]{0,2}/u.exec(amount)[0]]
  }
  let stem =
    /^(.{2,}?)(?:하|되|시키|시켰|했|됐|한|할|함|된|될|됨|해|돼)(?:.*)$/u.exec(word)?.[1] ??
    /^(.+?)(?:었|았|였)(?:.*)$/u.exec(word)?.[1]
  if (!stem) {
    stem = word
    for (let i = 0; i < 2; i++) {
      stem = stem.replace(tails, '') || stem
    }
  }
  return [...new Set([...bare(word), stem.slice(0, 2), word.slice(0, 2)])]
}

const plain = (text) =>
  text
    .replace(helper, '')
    .replace(sino, (_, number) => `${'일이삼사오육칠팔구십'.indexOf(number) + 1}`)
    .replace(/(?:한꺼번|한번)에/gu, '1번 ')
    .replace(
      /(?<=[번명개것권쪽]으로 )(?:보(?=[았고며지아])|본(?=다)|봤|여(?=[겼기])|인정하|인정했)/gu,
      '셈'
    )
    .replace(/가능성[을은도] \S+ 수 없/gu, '수 있')
    .replace(/잘라 (?=말)/gu, '')
    .replace(/수밖에 없/gu, '수밖에 ')
    .replace(/맞지\S* 않[가-힣]*/gu, '틀린')
    .replace(
      counted,
      (_, number, unit) => `${digits[number]}${unit} ${/반|학급/.test(unit) ? unit : ''} `
    )
    .replace(/(?:넣|포함하|포함시키|더하|들어 있|들어가)지\S*\s*(?=않|아니|못)/gu, '제외 ')
const tokens = (line) => line.match(/[\p{L}\p{N}%℃]+/gu) ?? []

function wordsIn(text) {
  const words = tokens(plain(text))
    .map((word, at) => ({ word, at }))
    .filter(({ word }) => !/^(?:때문|것|않|못|아니|없)/.test(word))
    .map(({ word, at }) => {
      const keys = keysOf(word)
      return { at, keys, slight: keys.some((key) => slight.test(key)), verbal: verbal.test(word) }
    })
    .filter(({ keys }) => !keys.some((key) => empty.test(key)))
  if (words.length) {
    words.at(-1).last = true
  }
  return words
}
const once = (words) => [...new Map(words.map((word) => [word.keys[0], word])).values()]
const strong = (words) => once(words).filter((word) => !word.slight).length
const names = (words) => words.some((word) => !word.slight && !word.verbal)

const negative =
  /않|못|아니|아닌|없|(?<![가-힣])안 (?:하|했|한|할|넣|세[었는어]|셌|센|쓰|썼|쳤|친|봤|본|보았|들었|되|됐|돼|뺐|했)|제외|빼|뺐|뺀|뺌|무효|어렵|어려|힘들|모른|모르|말고|빠뜨|빠졌|빠진|빠져|깜빡/u
const kinds = [
  ['아직 하지 않은 것', /아직|미처/u],
  ['견줄 것이 없음', /(?:비교|견주|견줄|대조).*(?:없|않|못)/u],
  ['겹침', /겹치|겹칠|겹쳐|겹쳤|중복/u],
  [
    '세는 방법',
    new RegExp(
      [
        // 세고, 재고, 빼고, 나눈 말
        '(?<![가-힣])(?:세(?:지|었|는|어|기로)|셌|셈하|헤아|쟀|재었|재어|잰 |뺐|빼고|뺀|빠졌|빠져)',
        '집계|더했|더하였|(?:경우|것)[를을] (?:말한|뜻한)|수와는? 다르|산정|합산|계산|측정|제외|무효|저울|타이머|기준|평균(?:을|에는|에서|은) ',
        // 무엇을 무엇으로 쳤는지
        '(?:것으로|번으로|때만|것만|만) (?:보|치|쳤|하였|했|적|표시|세|셌|받)',
        '[가-힣]으?로 (?:보았|본다|넣|묶|나누|나눠|나눴|정하|인정|여기|여겼|치지|쳤|보지 않)',
        '(?:횟수|점수|개수)[를는도].*(?:적|표시|기록|매기|매겼)|점수를|따로 (?:적|묶|표시|기록)',
        '(?:쪽|것|아이|학생|모습)[을를] (?:적었|적어|표시|기록)|[을를] 적었는데',
        // 누가 어떻게 살폈는지
        '(?:는지|경우).*(?:살피(?!게|려)|살펴|살폈|확인(?!하려|하게)|조사(?!하려|하게))',
        '같은 (?:질문|문항|그림|시험지|문제)|혼자|관찰[은을] (?:쉬|하지)'
      ].join('|'),
      'u'
    )
  ],
  [
    '한계',
    /일반화|단정|한계|가능성[을이은도]|(?:기|기는|기도|기가) (?:어렵(?!겠)|어려웠|힘들)|[가-힣]*(?:었을|았을|였을|졌을|했을|렸을|[여어아겨려져] 있을|다를|달라질|바뀔|커질|작아질|늘|줄|틀릴|많을|적을|클|작을|섞일) 수(?:도)? 있(?!게|도록)|느낌일|짐작|(?:달랐|달라졌)(?:으므로|기)|(?:덕|까닭|탓)도 있|지(?:는|도)? (?:아직 |잘 )?(?:모르(?:[겠지고며므나니]|는데)|모른다|몰라|몰랐|모를)|미지수|불확실|(?:분명|확실)(?:하지|치) 않|(?:지켜|두고) (?:보아|봐)야|조심스럽/u
  ],
  ['센 대상', /만 (?:대상|모|조사|해 보|살펴|골라|물|보았|한 것)|대상으로|에서만|번씩|주씩만/u],
  [
    '하지 않은 것',
    /않|못[하했한할해함]|아니|아닌|없(?!이)|(?<![가-힣])안 (?:하|했|한|할|넣|세[었는어]|셌|센|쓰|썼|쳤|친|봤|본|보았|들었|되|됐|돼|뺐|했)/u
  ]
]
const counting = /세는 방법|겹침|센 대상/u
// Small words that turn a statement around. The new sentence has to say them in its own way.
const turns = [
  [
    /기[는도가]? (?:어렵|어려|힘들)/u,
    /어렵|어려|힘들|수[는도]? 없|못[하했한]|모르|모른|불확실|불분명|분명하지 않/u
  ],
  [
    /말하|말할|단정|장담|확신|일반화/u,
    /말[하할한]|단정|장담|확신|일반화|판단|모른|모르|[기수][는도]? (?:어렵|어려|힘들|없)/u
  ],
  [/아직|미처/u, /아직|미처|앞으로|예정|계획/u],
  [
    /에서만|씩만|만 (?:대상|모|조사|해|살펴|골라|물|보았|한 것|세|셌|쟀|재)/u,
    /만(?![가-힣])|만[을은의이]|만으로|뿐|한정|대상/u
  ],
  [
    /제외|무효|(?<![가-힣])(?:빼|뺐|뺀)|(?:넣|포함하|더하)지\S* (?:않|아니|못)/u,
    /제외|무효|(?<![가-힣])(?:빼|뺐|뺀|뺄|뺌)|(?:넣|포함하|더하|세|치|재|적|쓰|들어 있|들어가)지\S* (?:않|아니|못)|안 (?:넣|세|센|셌|쳤|친)|없/u
  ]
]
// What somebody means to do does not stand for what was done.
const plan = /^(?:아직|생각이|계획|예정|위해|위하여)|려고$/u
const amounts = (text) =>
  text.match(/\d[\d,.]*\s*(?:명|개|번|권|점|%|건|마리|가정|kg|g|cm|m|회|쪽|문장|문항)/gu) ?? []

/** A clause that names nothing, such as "계산하였다", belongs to the one before it. */
function clausesOf(lines) {
  const clauses = []
  for (const line of lines) {
    // A saved list or heading contains its marker. A submitted block only carries the words.
    const content = line.replace(/^\s*(?:\d{1,3}[.)](?!\d)|[①-⑳•□])\s*/u, '')
    for (const sentence of content.split(sentenceEnd)) {
      let open
      for (const part of sentence.replace(/\.$/u, '').split(ending)) {
        const words = wordsIn(part)
        if (open && !(names(open.words) && names(words))) {
          const from = sentence.indexOf(open.text)
          open.text = sentence.slice(from, sentence.indexOf(part, from) + part.length)
          open.tail = { head: open.words, words }
          open.words = wordsIn(open.text)
        } else {
          open = { text: part, words }
          clauses.push(open)
        }
      }
    }
  }
  return clauses.map((clause) => ({
    ...clause,
    kind: kinds.find(([, form]) => form.test(clause.text))?.[0]
  }))
}

/** Where a line says no. What stands before a colon speaks for all of it. */
function denialsIn(line) {
  const before = tokens(line.slice(0, line.lastIndexOf(':') + 1)).length
  return tokens(line).flatMap((word, at) =>
    negative.test(`${word} `) ? [{ at, wide: at < before }] : []
  )
}

/**
 * Single sentences of the new report, a list item together with the line above the list, and up to
 * three sentences in a row, because one long clause may have been cut into short ones.
 */
function sentencesOf(blocks) {
  const found = []
  // Paragraphs that follow each other; anything else between them starts a new row.
  const rows = [[]]
  let above = ''
  for (const block of blocks) {
    if (block.type === 'table') {
      found.push(...block.rows.map((row) => row.join(' ')))
    } else if (typeof block.text === 'string' && /^(?:number|bullet)$/.test(block.type)) {
      found.push(block.text, `${above} ${block.text}`)
    } else if (typeof block.text === 'string') {
      above = block.text
      const parts = block.text.split(sentenceEnd)
      found.push(...parts)
      if (block.type === 'paragraph') {
        rows.at(-1).push(...parts)
        continue
      }
    }
    rows.push([])
  }
  const together = rows.flatMap((row) =>
    [2, 3].flatMap((size) =>
      row.slice(size - 1).map((_, at) => ({ text: row.slice(at, at + size).join(' '), size }))
    )
  )
  return [...found.map((text) => ({ text, size: 1 })), ...together].map(({ text, size }) => ({
    text,
    size,
    words: wordsIn(text),
    keys: new Set(wordsIn(text).flatMap(({ keys }) => keys)),
    denials: denialsIn(plain(text)),
    plans: tokens(plain(text)).flatMap((word, at) => (plan.test(word) ? [at] : [])),
    amounts: amounts(text)
  }))
}

/** Things named side by side: each of them has to stay, not just most of the words. */
const partsOf = (text) =>
  text
    .split(
      /(?<=는지)[와도를]?\s|(?<=거나|[가-힣](?<!계획|예정|생각)이나)\s|(?<=[가-힣]{2}[와과])\s(?!연결|이어|함께|같|다르|다른|달라|달리|비교|견주|나란히|짝)|[,·]\s*/u
    )
    .map(wordsIn)
    .filter((words) => strong(words))

/** The clauses of the original that no sentence of the new report still says. */
export function lostFacts(lines, blocks) {
  const clauses = clausesOf(lines)
  const uses = new Map()
  for (const { words } of clauses) {
    for (const { keys } of once(words)) {
      uses.set(keys[0], (uses.get(keys[0]) ?? 0) + 1)
    }
  }
  const weigh = (word) =>
    (word.slight ? 0.25 : word.verbal && !word.last ? 0.5 : 1) /
    Math.sqrt(uses.get(word.keys[0]) ?? 1)
  const total = (words) => words.reduce((sum, word) => sum + weigh(word), 0)
  /** How much of the wanted words stands together in the sentence, with its no beside it. */
  const share = (wanted, { words, keys, denials, plans }, denied = false, done = false) => {
    const list = once(wanted)
    const all = total(list) || 1
    const most = total(list.filter((word) => word.keys.some((key) => keys.has(key)))) / all
    if (most < 0.4) {
      return 0
    }
    const length = list.length * 2 + 2
    let best = 0
    for (let from = 0; from === 0 || from + length <= words.length; from++) {
      const near = words.slice(from, from + length)
      const found = near.filter(({ keys }) =>
        list.some((word) => word.keys.some((key) => keys.includes(key)))
      )
      const said = denials.some(
        ({ at, wide }) => wide || (at >= found[0]?.at - 3 && at <= found.at(-1)?.at + 4)
      )
      const planned = plans.some((at) => at >= found[0]?.at - 3 && at <= found.at(-1)?.at + 2)
      if ((!denied || said) && !(done && planned)) {
        const keys = new Set(found.flatMap((word) => word.keys))
        best = Math.max(best, total(list.filter((word) => word.keys.some((key) => keys.has(key)))))
      }
    }
    return best / all
  }
  /** One of the things side by side is there when its rarest name is. */
  const named = (part, sentence) => {
    const [name] = (strong(part) > 3 ? [] : once(part))
      .filter((word) => !word.slight && !word.verbal)
      .sort((a, b) => weigh(b) - weigh(a))
    const there = ({ keys }) => keys.some((key) => name.keys.includes(key))
    return (!name || sentence.words.some(there)) && share(part, sentence) >= 0.5
  }
  const written = sentencesOf(blocks)
  const isLost = ({ text, words, kind, tail }) => {
    const denied = negative.test(plain(text))
    const turned = turns.filter(([form]) => form.test(text))
    const parts = partsOf(text)
    const own = new Set(amounts(text))
    const done = counting.test(kind) && !tokens(text).some((word) => plan.test(word))
    const last = words.at(-1).keys[0]
    const act = words.findLast(({ keys }) => acts.includes(keys[0]) || keys[0] === '쓰다')?.keys[0]
    const score = (wanted, sentence) => {
      const said = share(wanted, sentence, denied, done)
      if (
        !said ||
        turned.some(([, form]) => !form.test(sentence.text)) ||
        (wanted === words && parts.length > 1 && !parts.every((part) => named(part, sentence)))
      ) {
        return 0
      }
      // An outcome alone cannot establish how it was counted.
      const outcome = counting.test(kind) && sentence.amounts.some((amount) => !own.has(amount))
      const acted =
        !/방법|겹침/.test(kind) ||
        [last, ...(act ? [act, ...acts] : [])].some((key) => sentence.keys.has(key))
      return said * (outcome ? 0.75 : 1) * (acted ? 1 : 0.75)
    }
    // The longer a clause, the more of it is wording.
    const base = /방법|겹침/.test(kind) ? 0.63 : 0.55
    const enough = Math.max(0.5, base - 0.015 * Math.max(0, strong(words) - 4))
    const stands = (wanted) =>
      written.some(
        (sentence) =>
          // Only a long clause is worth cutting, and its parts have to hold nearly all of it.
          (sentence.size === 1 || strong(wanted) > 3) &&
          score(wanted, sentence) >= enough + (sentence.size > 1 ? 0.25 : 0)
      )
    if (stands(words)) {
      return false
    }
    // What was named side by side may stand in sentences of its own.
    const apart =
      !counting.test(kind) && parts.length > 1 && parts.every((part) => strong(part) > 1)
    if (apart && parts.every(stands)) {
      return false
    }
    // "따로 세어 보지는 않았다" may leave the clause it followed, if nothing else is counted.
    const rare = tail?.words.length && tail.words.every(({ keys }) => !(uses.get(keys[0]) > 1))
    return !(
      rare &&
      stands(tail.words) &&
      written.some((sentence) => share(tail.head, sentence) >= 0.5)
    )
  }
  return clauses
    .filter((clause) => clause.kind && clause.words.length && isLost(clause))
    .map(({ kind, text }) => ({ kind, text }))
}

export const factClauses = (lines) => clausesOf(lines).filter(({ kind }) => kind)
