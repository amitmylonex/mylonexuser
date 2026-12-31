import useSlowNotice from './useSlowNotice'
import './fabric-loader.css'

/** The small loader for use inside a page. It stays invisible for the first moment, so quick loads do not flash. */
export default function FabricLoader({ label }: { label: string }) {
  const slow = useSlowNotice()
  return <div role="status" className="fabric-loader flex min-h-12 items-center gap-3 text-sm text-muted">
    <svg className="h-4 w-16 shrink-0" viewBox="0 0 61 16" aria-hidden="true">
      <path stroke="#233DFF" d="M3 8Q8.5 2 14 8T25 8T36 8T47 8T58 8" />
      <path stroke="#7AD859" d="M3 8Q8.5 14 14 8T25 8T36 8T47 8T58 8" />
    </svg>
    <span>{label}{slow && ' Still working, thanks for waiting…'}</span>
  </div>
}
