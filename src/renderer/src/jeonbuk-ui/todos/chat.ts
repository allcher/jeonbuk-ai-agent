import { jeonbukUI } from '@/jeonbuk-ui/mode'
import { isTodoQuestion, type TodoRef, type TodoReply } from '#shared/jeonbuk-todos'
import { isSchoolToolQuestion } from '#shared/jeonbuk-tools'
import { toast } from 'sonner'
import { todoError } from './use-todos'

export const answerEvent = 'school-todo-answer'
export type TodoAnswer = { session: string; question: string; reply: TodoReply }

export function requestTodoAnswer(session: string, question: string, choice?: TodoRef) {
  if (!jeonbukUI || isSchoolToolQuestion(question) || !isTodoQuestion(question)) {
    return false
  }
  const answer = window.api.app.askTodos?.(session, question, choice)
  if (!answer) {
    return false
  }
  void answer.then(
    (reply) => {
      window.dispatchEvent(
        new CustomEvent<TodoAnswer>(answerEvent, { detail: { session, question, reply } })
      )
    },
    (error) => toast.error(todoError(error))
  )
  return true
}
