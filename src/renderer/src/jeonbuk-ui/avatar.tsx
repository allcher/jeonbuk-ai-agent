import { cn } from '@/lib/class-names'
import { jeonbukUI } from './mode'

export const teacherAvatar = jeonbukUI
  ? (name: string, className?: string, style?: React.CSSProperties) => (
      <span aria-hidden className={cn('jb-initial', className)} style={style}>
        {Array.from(name)[0]}
      </span>
    )
  : null
