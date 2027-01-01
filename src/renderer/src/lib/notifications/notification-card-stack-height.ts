/** Keep corner notifications anchored above the status bar as workspace layouts change. */
export const NOTIFICATION_CARD_STACK_BOTTOM = '2.5rem'

/** Below the title bar, sidebar tabs (h-10) and file tools (h-7), with 1rem for the raised close button. */
export const SCHOOL_NOTIFICATION_TOP =
  'calc(var(--app-header-height) + 5.25rem + env(safe-area-inset-top, 0px))'

/** The notification card stack's height plus its gap, unset while empty; the toaster sits above it. */
export const NOTIFICATION_CARD_STACK_HEIGHT_VAR = '--notification-card-stack-height'
