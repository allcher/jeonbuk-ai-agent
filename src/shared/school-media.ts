export type ModelKind = 'llm' | 'image' | 'video'
export type SchoolPrice = {
  credits: number
  bound: 'exact' | 'maximum' | 'minimum' | 'approximate'
}
export type ModelEntry = {
  id: string
  kind: ModelKind
  label: string
  size: string
  description: string
  quoteOnly?: boolean
  group?: string
  company?: string
  status?: string
  rank?: number
  rates?: { input: number; output: number }
  price?: SchoolPrice
}
export type ModelList = { rows: ModelEntry[]; count: number; selected?: string; stale?: boolean }
export type PictureState = {
  pending?: {
    direct?: boolean
    id: string
    folder: string
    model: string
    size: string
    prompt: string
    price?: SchoolPrice
    remaining?: number
    canCreate: boolean
  }
  busy: boolean
  paused: boolean
  message: string
  showing?: string
  image?: string
  records: { id: string; folder: string; name: string; at: number; cost?: number; model: string }[]
}
export type PictureRequest =
  | { action: 'inline'; sessionId: string; name: string }
  | { action: 'list' | 'resume' }
  | { action: 'preview' | 'undo'; id: string }
  | { action: 'answer'; id: string; allow: boolean }
export type SchoolMediaApi = {
  schoolPicture?: (request: PictureRequest) => Promise<PictureState>
  onSchoolPicture?: (fn: (state: PictureState) => void) => () => void
  schoolModels?: (request: {
    kind: ModelKind | 'all'
    page: number
    pick?: string
  }) => Promise<ModelList>
}
