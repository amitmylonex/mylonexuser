import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import useSlowNotice from './useSlowNotice'
import './page-loader.css'

/** The shapes of public/images/mylonex-mark.svg, unchanged. The threads only reveal them. */
const GREEN = 'M1624 928 1141 241 1060 352 1404 818H1250L1082 586 844 910 598 578 340 928H480L598 768 844 1102 1082 776 1190 928Z'
const BLUE = 'M1172 56 842 496 604 168 56 928H194L604 360 842 700 1240 152Z'
/** Matches the delay in page-loader.css before the loader appears. */
const APPEARS_AFTER = 250

// One full-page wait often follows another (page code, then session). They continue as one animation.
let startedAt = 0
let endedAt = -Infinity
let onScreen = 0
let leaving: HTMLElement | null = null

/** Fills the screen while a whole page is loading, then fades out over the page that replaces it. */
export default function PageLoader({ label }: { label: string }) {
  const id = useId().replace(/\W/g, '')
  const root = useRef<HTMLDivElement>(null)
  const slow = useSlowNotice()
  const [elapsed] = useState(() => {
    const now = performance.now()
    return onScreen || now - endedAt < 300 ? now - startedAt : 0
  })

  useLayoutEffect(() => {
    const element = root.current
    onScreen++
    startedAt = performance.now() - elapsed
    leaving?.remove()
    leaving = null
    return () => {
      onScreen--
      endedAt = performance.now()
      const shownFor = endedAt - startedAt
      if (!element || shownFor < APPEARS_AFTER) return
      const copy = element.cloneNode(true) as HTMLElement
      copy.removeAttribute('role')
      copy.setAttribute('aria-hidden', 'true')
      copy.style.setProperty('--elapsed', `${-shownFor}ms`)
      copy.classList.add('page-loader-leaving')
      leaving = copy
      document.body.append(copy)
      window.setTimeout(() => copy.remove(), 350)
    }
  }, [elapsed])

  return <div ref={root} role="status" className="page-loader" style={{ '--elapsed': `${-elapsed}ms` } as CSSProperties}>
    <div className="page-loader-content">
      <svg viewBox="48 48 1584 1062" aria-hidden="true">
        <defs>
          <mask id={`${id}-green`} maskUnits="userSpaceOnUse" x="0" y="0" width="1700" height="1160">
            <path className="page-loader-thread page-loader-second" pathLength="1" d="M370 985 598 672 844 1006 1082 680 1220 873 1510 873 1070 240" />
          </mask>
          <mask id={`${id}-blue`} maskUnits="userSpaceOnUse" x="0" y="0" width="1700" height="1160">
            <path className="page-loader-thread" pathLength="1" d="M90 980 604 262 842 598 1250 40" />
          </mask>
        </defs>
        <path className="page-loader-ghost" fill="#7ED95F" d={GREEN} />
        <path className="page-loader-ghost" fill="#2D46FA" d={BLUE} />
        <g mask={`url(#${id}-green)`}><path fill="#7ED95F" d={GREEN} /></g>
        <g mask={`url(#${id}-blue)`}><path fill="#2D46FA" d={BLUE} /></g>
      </svg>
      <p>{label}</p>
      <p className="page-loader-slow">{slow && 'Still working, thanks for waiting…'}</p>
    </div>
  </div>
}
