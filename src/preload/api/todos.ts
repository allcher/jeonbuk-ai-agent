import { ipcRenderer } from 'electron'
import type { TodoApi } from '#shared/jeonbuk-todos'
import { subscribeToIpc } from './subscribe-to-ipc'

export const todoApi: TodoApi = {
  todos: (request) => ipcRenderer.invoke('app:todos', request),
  onTodos: (fn) => subscribeToIpc('app:todos-changed', (_event, snapshot) => fn(snapshot))
}
