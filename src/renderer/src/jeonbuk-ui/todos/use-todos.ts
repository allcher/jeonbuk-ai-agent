import { useCallback, useEffect, useState } from 'react'
import type { TodoApi, TodoRequest, TodoSnapshot } from '#shared/jeonbuk-todos'

export function todoError(error: unknown) {
  const message = error instanceof Error && error.message.split('Error: ').at(-1)
  return message && /^[가-힣]/.test(message)
    ? message
    : '내 할 일을 열지 못했습니다. 다시 시도해 주세요.'
}

export function useTodos(api: Partial<TodoApi>) {
  const [snapshot, setSnapshot] = useState<TodoSnapshot>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const update = useCallback((next: TodoSnapshot) => {
    setSnapshot((current) => (current && current.revision >= next.revision ? current : next))
  }, [])
  const run = useCallback(
    async (request: TodoRequest) => {
      setBusy(true)
      setError('')
      try {
        if (!api.todos) {
          throw new Error('이 컴퓨터에서 내 할 일을 다시 열어 주세요.')
        }
        const next = await api.todos(request)
        update(next)
        return true
      } catch (e) {
        setError(todoError(e))
        return false
      } finally {
        setBusy(false)
      }
    },
    [api, update]
  )
  useEffect(() => {
    const unsubscribe = api.onTodos?.(update)
    void run({ action: 'read' })
    return unsubscribe
  }, [api, run, update])
  const remaining = snapshot?.items.filter(
    (item) => item.doneAt === null && item.deletedAt === null
  ).length
  return { snapshot, busy, error, run, remaining }
}
export type TodoView = ReturnType<typeof useTodos>
