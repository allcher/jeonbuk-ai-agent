import { useEffect, useState } from 'react'
import { HangulPreview } from './HangulPreview'
import { hangulEvent, type HangulLocation } from './open-hangul'

export function OrcaHangulPreview() {
  const [location, setLocation] = useState<HangulLocation>()
  useEffect(() => {
    const show = (event: Event) => {
      if (!(event instanceof CustomEvent)) {
        return
      }
      event.preventDefault()
      setLocation(event.detail)
    }
    window.addEventListener(hangulEvent, show)
    return () => window.removeEventListener(hangulEvent, show)
  }, [])
  return location ? (
    <HangulPreview
      key={JSON.stringify(location)}
      {...location}
      close={() => setLocation(undefined)}
    />
  ) : null
}
