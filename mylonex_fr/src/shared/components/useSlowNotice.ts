import { useEffect, useState } from 'react'

/** Becomes true when a wait has gone on for long enough to look stuck. */
export default function useSlowNotice(delay = 5000) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), delay)
    return () => window.clearTimeout(timer)
  }, [delay])
  return slow
}
