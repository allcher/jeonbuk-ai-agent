// SOUL.md: who a bot is. Seeded with a starter line the owner replaces; its first paragraph describes the bot.
import {
  createMarkdownFenceRangeCursor,
  getMarkdownFenceRanges
} from './markdown/markdown-fence-scanner'

const SCHOOL_STARTER =
  '작업실 밖의 것이 필요하면 뒤지지 말고, 그 파일을 이 폴더에 넣어 달라고 부탁한다.'

export function schoolFolderGreeting(name: string) {
  const topic = name.replace(/\s+/gu, ' ')
  const subject = topic.replace(/ ?(?:수업(?: ?(?:자료|준비))?|자료)$/u, '')
  const lesson =
    /^(?:([1-6]학년) ?)?(국어|수학|사회|과학|영어|도덕|체육|음악|미술|실과|통합교과)$/.exec(subject)
  if (lesson) {
    return {
      title: `${[lesson[1], lesson[2]].filter(Boolean).join(' ')} 수업을 도와드릴게요.`,
      subtitle: '단원을 알려 주시면 활동지나 평가 자료를 만들 수 있어요.'
    }
  }
  if (/^[1-6]학년$/.test(subject)) {
    return {
      title: `${subject} 수업을 도와드릴게요.`,
      subtitle: '어떤 과목의 어느 단원을 준비할까요?'
    }
  }
  if (/^수업 ?(?:준비|자료)$/.test(topic)) {
    return {
      title: '수업 준비를 도와드릴게요.',
      subtitle: '학년과 과목, 가르칠 단원을 알려 주세요.'
    }
  }
  if (/^가정 ?통신문$/.test(topic)) {
    return {
      title: '가정통신문 작성을 도와드릴게요.',
      subtitle: '가정에 알릴 내용을 알려 주시면 초안을 만들 수 있어요.'
    }
  }
  if (/^(?:공문 ?)?기안(?:문)?$/.test(topic)) {
    return {
      title: '기안문 작성을 도와드릴게요.',
      subtitle: '목적과 일정을 알려 주시면 초안을 만들 수 있어요.'
    }
  }
  if (/^(?:교육 ?)?연구 ?대회$/.test(topic)) {
    return {
      title: '연구대회 준비를 도와드릴게요.',
      subtitle: '요강을 넣어 주시면 일정과 제출 서류를 정리할 수 있어요.'
    }
  }
  return { title: `‘${name}’ 폴더를 맡았어요.`, subtitle: '어떤 일을 맡길까요?' }
}

export function starterSoul(name: string, school = false, folder = false): string {
  if (school && folder) {
    const { title, subtitle } = schoolFolderGreeting(name)
    return `# ${name}\n\n${title} ${subtitle}\n\n${SCHOOL_STARTER}\n`
  }
  const line = school
    ? SCHOOL_STARTER
    : `Describe ${name} here: what it is for, how it talks, and what it must never do.`
  return `# ${name}\n\n${line}\n`
}

const STARTER_LINE = /^Describe .+ here: what it is for, how it talks, and what it must never do\.$/
const isStarterLine = (line: string) => line === SCHOOL_STARTER || STARTER_LINE.test(line)

/** SOUL.md is empty, only its heading, or still the starter: its heading and the starter line. */
export function isStarterSoul(soul: string): boolean {
  const [heading, line = '', ...rest] = soul.trim().split(/\r?\n\s*\r?\n/, 3)
  return (
    heading === '' ||
    (/^# .+$/.test(heading) && (line === '' || isStarterLine(line)) && rest.length === 0)
  )
}

const HEADING_LINE = /^ {0,3}#{1,6}[ \t].*$/gm

// Its paragraphs, each on one line; a heading outside a code block ends at its own line, as in Markdown.
function paragraphsOf(soul: string): string[] {
  const text = soul.replace(/\r\n/g, '\n')
  const isInFence = createMarkdownFenceRangeCursor(getMarkdownFenceRanges(text))
  return text
    .replace(HEADING_LINE, (line, start: number) => (isInFence(start) ? line : `\n${line}\n`))
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
}

// `#support answers questions.` is a sentence opening with a channel name; `#support bot` is a heading typed without its space.
const HEADING_ENTRY = /^#(?![\p{Ll}\d]\S*\s.*[.!?\u3002\uff01\uff1f]$)/u

/** The first paragraph that isn't a heading or the starter line, or null when there is none. */
export function soulDescription(soul: string): string | null {
  // The starter line keeps the name the bot was created with, so a renamed bot's is matched by shape.
  return (
    paragraphsOf(soul).find((entry) => !HEADING_ENTRY.test(entry) && !isStarterLine(entry)) ?? null
  )
}
