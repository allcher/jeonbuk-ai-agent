import { jeonbuk } from '#shared/jeonbuk'

export function ThinkingLevel({ model }: { model?: string }) {
  const choice = jeonbuk.models.find((item) => item.id === model?.split('/').at(-1))
  if (!choice) {
    return null
  }
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">생각하는 정도</span>
      <span className="font-medium">{choice.effort === 'medium' ? '보통' : '낮음'}</span>
    </div>
  )
}
