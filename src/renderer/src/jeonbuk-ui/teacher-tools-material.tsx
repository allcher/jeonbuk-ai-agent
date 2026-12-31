const fields: Record<string, string> = {
  title: '제목',
  kind: '종류',
  due: '마감일',
  dueTime: '마감 시각',
  author: '보낸 부서 또는 역할',
  sender: '보낸 사람',
  place: '장소',
  memo: '메모',
  messageNo: '쪽지 번호',
  relatedNos: '관련 쪽지',
  correction: '고칠 내용',
  query: '검색어',
  year: '연도',
  month: '월',
  day: '일',
  date: '날짜',
  text: '보낼 글',
  region: '지역',
  school: '학교',
  keyword: '찾을 말'
}

function showValue(name: string, value: unknown) {
  if (name === 'kind' && (value === 'task' || value === 'event')) {
    return value === 'task' ? '할 일' : '일정'
  }
  if (typeof value === 'string') {
    return value || '빈칸'
  }
  return JSON.stringify(value, null, 2)
}

export function ToolMaterial({ material }: { material: string }) {
  const entries = Object.entries(JSON.parse(material) as Record<string, unknown>)
  if (!entries.length) {
    return <p>따로 보낼 내용이 없습니다.</p>
  }
  return (
    <div className="space-y-2 text-sm">
      <dl className="grid max-h-[35vh] grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 overflow-auto rounded-md bg-muted p-3">
        {entries.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="max-w-32 font-medium wrap-anywhere">
              {Object.hasOwn(fields, key) ? fields[key] : key}
            </dt>
            <dd dir="auto" className="wrap-anywhere whitespace-pre-wrap">
              {showValue(key, value)}
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary className="cursor-pointer text-muted-foreground">보낼 값 그대로 보기</summary>
        <pre className="mt-2 max-h-[30vh] overflow-auto rounded-md bg-muted p-3 wrap-anywhere whitespace-pre-wrap">
          {material}
        </pre>
      </details>
    </div>
  )
}
