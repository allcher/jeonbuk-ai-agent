export type ToolDescription = {
  id: string
  title: string
  purpose: string
  destination: string
  changes: boolean
  confirm: boolean
}
export type ToolView = {
  enabled: boolean
  schoolReady: boolean
  suites: { id: string; title: string }[]
  available: ToolDescription[]
  selected: ToolDescription[]
  warning?: string
}
export type ToolRequest =
  | { action: 'status'; botId?: string }
  | { action: 'power'; enabled: boolean }
  | { action: 'discover'; botId: string }
  | { action: 'school' | 'disconnectSchool'; botId: string }
  | { action: 'list'; botId: string; suite: string }
  | { action: 'select'; botId: string; id: string; enabled: boolean }
export type ToolPrompt = { id: string; bot: string; tool: ToolDescription; material: string }
export type ToolNotice =
  | { type: 'changed' }
  | { type: 'prompt'; prompt: ToolPrompt | null }
  | { type: 'result'; botId: string; tool: string; message: string; text?: string }

export type TeacherToolApi = {
  teacherTools: (request: ToolRequest) => Promise<ToolView>
  onTeacherTool: (receive: (notice: ToolNotice) => void) => () => void
  answerTeacherTool: (id: string, answer: boolean) => Promise<void>
}

export function isSchoolToolQuestion(text: string): boolean {
  return /^\s*학교\s*(?:도구(?:로|에서|의|를)?|할\s*일[을이가은에]?)(?:\s|[?!.]|$)/.test(text)
}
