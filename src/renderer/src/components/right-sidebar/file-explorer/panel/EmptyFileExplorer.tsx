import { jeonbukUI } from '@/jeonbuk-ui/mode'
import { useTranslate } from '@/i18n/use-translate'

export function EmptyFileExplorer(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex h-full items-center justify-center text-[11px] text-muted-foreground px-4 text-center">
      {jeonbukUI
        ? '왼쪽에서 폴더를 골라 주세요.'
        : t(
            'auto.components.right.sidebar.FileExplorer.79b1537dd3',
            'Select a workspace to browse files'
          )}
    </div>
  )
}
