import '../../assets/renderer.css'
import '../looks.css'
import { createRoot } from 'react-dom/client'
import type { TodoApi } from '#shared/jeonbuk-todos'
import { TodoList, TodoFeedback } from './TodoList'
import { useTodos } from './use-todos'

declare const todoWindow: TodoApi

function MiniTodos() {
  const view = useTodos(todoWindow)
  return (
    <main className="scrollbar-sleek h-screen space-y-3 overflow-y-auto bg-background p-3 text-sm text-foreground">
      <h1 className="font-semibold">
        내 할 일{view.remaining !== undefined && ` · 남은 일 ${view.remaining}개`}
      </h1>
      <TodoFeedback view={view} />
      <TodoList view={view} />
    </main>
  )
}
document.documentElement.classList.toggle('dark', location.hash === '#dark')
createRoot(document.getElementById('root')!).render(<MiniTodos />)
