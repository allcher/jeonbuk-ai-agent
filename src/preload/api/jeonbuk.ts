import { ipcRenderer } from 'electron'
import type { SchoolApi } from '#shared/jeonbuk'
import { subscribeToIpc } from './subscribe-to-ipc'
import { todoApi } from './todos'

export const schoolApi = {
  schoolMode:
    process.env.JEONBUK_DESKTOP === '1' && ipcRenderer.sendSync('app:school-mode') === 'orca'
      ? 'orca'
      : 'teacher',
  setSchoolMode: (mode) => ipcRenderer.invoke('app:school-mode-change', mode),
  schoolPicture: (request) => ipcRenderer.invoke('app:school-picture', request),
  onSchoolFilesChanged: (fn) => subscribeToIpc('app:school-files-changed', () => fn()),
  onSchoolPicture: (fn) => subscribeToIpc('app:school-picture-state', (_event, state) => fn(state)),
  schoolModels: (request) => ipcRenderer.invoke('app:school-models', request),
  ...todoApi,
  teacherTools: (request) => ipcRenderer.invoke('app:teacher-tools', request),
  onTeacherTool: (receive) =>
    subscribeToIpc('app:teacher-tool-notice', (_event, notice) => receive(notice)),
  answerTeacherTool: (id, answer) => ipcRenderer.invoke('app:teacher-tool-answer', id, answer),
  previewTodos: (text, role) => ipcRenderer.invoke('app:todos-preview', text, role),
  askTodos: (session, text, choice) => ipcRenderer.invoke('app:todos-ask', session, text, choice),
  schoolDesk: (request) => ipcRenderer.invoke('app:school-folder', 'desk', request),
  openSchoolHtml: (category, name, large) =>
    ipcRenderer.invoke('app:school-folder', large ? 'browser' : 'lesson', [category, name]),
  schoolHtml: (category, name) =>
    ipcRenderer.invoke('app:school-folder', 'preview', [category, name]),
  onSchoolChange: (fn) => subscribeToIpc('app:school-change', (_event, change) => fn(change)),
  schoolFolder: (mode, input) => ipcRenderer.invoke('app:school-folder', mode, input),
  jeonbukCredits: (key) => ipcRenderer.invoke('app:jeonbuk-credits', key),
  onCreditReading: (fn) => subscribeToIpc('app:school-meter', (_event, reading) => fn(reading)),
  forgetSchoolKey: () => ipcRenderer.invoke('app:school-forget-key'),
  onSchoolAccount: (fn) => subscribeToIpc('app:school-account', (_event, state) => fn(state))
} satisfies SchoolApi
