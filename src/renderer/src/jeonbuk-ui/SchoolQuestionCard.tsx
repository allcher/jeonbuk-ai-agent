import { lazy, Suspense, type ComponentProps } from 'react'

const Question = lazy(async () => ({
  default: (await import('@/components/native-chat/prompts/NativeChatQuestionCard'))
    .NativeChatQuestionCard
}))

export function SchoolQuestionCard(props: ComponentProps<typeof Question>) {
  return (
    <Suspense fallback={<p role="status">선택지를 불러오고 있어요.</p>}>
      <Question {...props} />
    </Suspense>
  )
}
