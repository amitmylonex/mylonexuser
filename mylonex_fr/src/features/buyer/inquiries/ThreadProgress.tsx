import { useEffect, useRef, useState } from 'react'
import { steps, type Progress } from './inquiry-view'

/** The stages as one thread: twisted yarn up to the knot where the line is now, loose stitches after it. */
export default function ThreadProgress({ step, tone }: Pick<Progress, 'step' | 'tone'>) {
  const ref = useRef<HTMLOListElement>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (seen || !ref.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setSeen(true)
    }, { threshold: 0.5 })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen])

  return <ol ref={ref} className="inq-thread" data-seen={seen} data-tone={tone} aria-label={`Progress: step ${step + 1} of ${steps.length}`}>
    {steps.map((name, index) => {
      const state = index < step ? 'past' : index === step ? 'now' : 'next'
      return <li key={name} data-state={state} aria-current={state === 'now' ? 'step' : undefined} style={{ '--i': index } as React.CSSProperties}>
        <span className="inq-knot" aria-hidden="true" />
        <span className="inq-step">{name}<span className="sr-only">{state === 'past' ? ', done' : state === 'next' ? ', not yet' : ''}</span></span>
      </li>
    })}
  </ol>
}
