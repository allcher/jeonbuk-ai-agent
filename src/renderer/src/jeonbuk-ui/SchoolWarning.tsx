import { schoolWarning } from '#shared/jeonbuk'

export function SchoolWarning() {
  return (
    <ul
      lang="ko"
      className="grid w-full max-w-md list-none gap-1 text-left text-sm leading-5 font-normal whitespace-normal break-keep wrap-normal text-foreground"
    >
      {schoolWarning.map(({ symbol, label, text }) => (
        <li key={label} className="flex items-start gap-1">
          <span aria-hidden="true" className="w-4 shrink-0 text-center">
            {symbol}{' '}
          </span>
          <span>
            <strong className="font-bold">{label}</strong>: {text}
          </span>
        </li>
      ))}
    </ul>
  )
}
