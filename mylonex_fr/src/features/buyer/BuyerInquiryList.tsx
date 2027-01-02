import RecentSubmission from './RecentSubmission'
import { readSubmissionReceipt, dismissSubmissionReceipt } from './submission-receipt'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { PortalEmpty } from '../../shared/components/PortalPanels'
import { portalRequest, usePortalData } from '../../shared/session/rfq-api'
import { InquirySkeleton } from './InquirySkeleton'
import InquiryGroupCard from './inquiries/InquiryGroupCard'
import InquiryDetail from './inquiries/InquiryDetail'
import LoomHero from './inquiries/LoomHero'
import { groupInquiries, inquiryProgress, type BuyerInquiryResults, type BuyerInquiryRow } from './inquiries/inquiry-view'
import './inquiries/inquiries.css'

export type { BuyerInquiryResults } from './inquiries/inquiry-view'

const tabs = [['all', 'All'], ['awaiting', 'Awaiting'], ['quoted', 'Quoted'], ['closed', 'Closed']] as const
type Filter = typeof tabs[number][0]
const browse = <a className="btn-primary" href="/buyer/inquiries/new">New RFQ</a>
const emptyItems: BuyerInquiryRow[] = []

const wide = () => window.matchMedia('(min-width: 1024px)')
function onWideChange(listener: () => void) {
  const query = wide()
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

export default function BuyerInquiryList({ buyerId }: { buyerId: string }) {
  const [receipt, setReceipt] = useState(() => readSubmissionReceipt(buyerId))
  const [status, setStatus] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const path = '/buyer/inquiries?' + new URLSearchParams({ q: query, status })
  const { data, error, loading, refresh } = usePortalData<BuyerInquiryResults>(path + '&page=1')
  const [additional, setAdditional] = useState<{ first: BuyerInquiryResults; latest: BuyerInquiryResults; items: BuyerInquiryRow[] }>()
  const [moreState, setMoreState] = useState<{ first: BuyerInquiryResults; pending: boolean; error?: string }>()
  const moreRequest = useRef<AbortController | null>(null)
  const endOfList = useRef<HTMLDivElement>(null)
  const extra = additional?.first === data ? additional : undefined
  const latest = extra?.latest ?? data
  const items = extra?.items ?? data?.items ?? emptyItems
  const groups = useMemo(() => groupInquiries(items), [items])
  const morePending = moreState && moreState.first === data && moreState.pending
  const moreError = moreState?.first === data ? moreState?.error : undefined
  const totals = data?.totals
  const hasNextPage = Boolean(latest && latest.page * latest.pageSize < latest.filteredTotal)
  const canLoadMore = hasNextPage && !loading && !error && search.trim() === query

  function cancelNextPage() {
    moreRequest.current?.abort()
    moreRequest.current = null
    setMoreState(undefined)
  }

  useEffect(() => () => {
    moreRequest.current?.abort()
    moreRequest.current = null
  }, [path])

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadMore = useCallback(async () => {
    if (!data || !latest || !canLoadMore || morePending || moreRequest.current) return
    const controller = new AbortController()
    moreRequest.current = controller
    setMoreState({ first: data, pending: true })
    try {
      const next = await portalRequest<BuyerInquiryResults>(path + '&page=' + (latest.page + 1), undefined, controller.signal)
      if (controller.signal.aborted) return
      const merged = new Map(items.map(item => [item.id, item]))
      next.items.forEach(item => merged.set(item.id, item))
      setAdditional({ first: data, latest: next, items: [...merged.values()] })
      setMoreState(undefined)
    } catch (cause) {
      if (!controller.signal.aborted) setMoreState({
        first: data, pending: false, error: cause instanceof Error ? cause.message : 'Could not load more inquiries.',
      })
    } finally {
      if (moreRequest.current === controller) moreRequest.current = null
    }
  }, [canLoadMore, data, items, latest, morePending, path])

  useEffect(() => {
    const target = endOfList.current
    if (!target || !canLoadMore || morePending || moreError) return

    let observing = true
    const observer = new IntersectionObserver(entries => {
      if (observing && entries.some(entry => entry.isIntersecting)) void loadMore()
    }, { rootMargin: '0px 0px 300px 0px' })
    observer.observe(target)
    return () => {
      observing = false
      observer.disconnect()
    }
  }, [canLoadMore, loadMore, moreError, morePending])

  const filtered = Boolean(query) || status !== 'all'
  // The strip keeps counting every open line while the list below is filtered.
  const [overview, setOverview] = useState<BuyerInquiryResults>()
  if (data && !loading && !filtered && overview !== data) setOverview(data)

  const [picked, setPicked] = useState<string>()
  const [sheet, setSheet] = useState(false)
  const isWide = useSyncExternalStore(onWideChange, () => wide().matches)
  const selected = (picked && (items.find(item => item.id === picked) ?? overview?.items.find(item => item.id === picked))) ||
    items.find(item => inquiryProgress(item).tone === 'action') || items[0]
  const side = useRef<HTMLDivElement>(null)

  // On a phone the back button should close the sheet, not leave the page.
  useEffect(() => {
    const close = () => setSheet(false)
    window.addEventListener('popstate', close)
    return () => window.removeEventListener('popstate', close)
  }, [])

  function pick(id: string) {
    setPicked(id)
    side.current?.scrollTo({ top: 0 })
    if (isWide || sheet) return
    window.history.pushState({ inquirySheet: true }, '')
    setSheet(true)
  }

  function showStatus(key: Filter) {
    if (key !== status || search.trim() !== query) cancelNextPage()
    setStatus(key)
    setQuery(search.trim())
  }

  return <div className="inq">
    <LoomHero totals={totals} overview={overview} onStage={(filter, firstId) => {
      showStatus(filter)
      if (firstId && isWide) pick(firstId)
      else { setPicked(undefined); document.getElementById('inquiry-list')?.scrollIntoView() }
    }} />
    {receipt && <RecentSubmission receipt={receipt} onDismiss={() => { dismissSubmissionReceipt(buyerId); setReceipt(null) }} />}
    <div className="inq-work">
      <div className="inq-list scroll-mt-24" id="inquiry-list">
        <form className="inq-search" onSubmit={event => { event.preventDefault(); setQuery(search.trim()) }} role="search">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" aria-label="Search by RFQ ID or fabric name"
            placeholder="RFQ number or fabric" maxLength={200} value={search}
            onChange={event => {
              const value = event.target.value
              if (value.trim() !== search.trim()) cancelNextPage()
              setSearch(value)
              if (!value.trim()) setQuery('')
            }} />
        </form>
        <div className="inq-filters" role="group" aria-label="Inquiry status">
          {tabs.map(([key, label]) => <button key={key} type="button" aria-pressed={status === key} onClick={() => showStatus(key)}>
            {label}{totals && <span>{key === 'all' ? totals.total : totals[key]}</span>}
          </button>)}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error} <button type="button" className="underline" onClick={refresh}>Retry</button></p>}
        <p role="status" className="sr-only">{loading ? data ? 'Updating results…' : 'Loading inquiries…' : morePending ? 'Loading more inquiries…' :
          latest && `${items.length} of ${latest.filteredTotal} ${latest.filteredTotal === 1 ? 'line' : 'lines'} shown`}</p>
        {loading && !data && [0, 1, 2].map(index => <InquirySkeleton key={index} />)}
        {latest && <div className="inq-results" aria-busy={loading}>
          {groups.map((group, index) => <InquiryGroupCard key={group.key} group={group} partial={filtered || (hasNextPage && index === groups.length - 1)}
            selected={isWide ? selected?.id : undefined} onPick={pick} isNew={id => receipt?.lines.some(line => line.inquiryId === id) ?? false} />)}
          {!items.length && !loading && !error &&
            <PortalEmpty title={filtered ? 'No matching inquiries' : 'No inquiries yet'}
              description={filtered ? 'Try a different search or status.' : 'Create your first RFQ to start receiving supplier quotes.'}
              action={filtered ? undefined : browse} />}
          <div className="space-y-3 [overflow-anchor:none]">
            {morePending && <InquirySkeleton />}
            {canLoadMore && moreError && <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
              <p role="alert" className="text-destructive">{moreError}</p>
              <button type="button" className="inq-button" onClick={loadMore}>Retry</button>
            </div>}
            {canLoadMore && !morePending && !moreError && <div ref={endOfList} aria-hidden="true" className="h-px" />}
          </div>
        </div>}
      </div>
      {isWide && selected && <div ref={side} className="inq-side" role="region" aria-label="Selected fabric" tabIndex={0}><InquiryDetail key={selected.id} item={selected} /></div>}
    </div>
    {!isWide && sheet && selected && <dialog ref={node => { if (node && !node.open) node.showModal() }} className="inq-sheet" aria-labelledby={'line-' + selected.id}
      onCancel={event => { event.preventDefault(); window.history.back() }}
      onClick={event => { if (event.target === event.currentTarget) window.history.back() }}>
      <InquiryDetail key={selected.id} item={selected} onClose={() => window.history.back()} />
    </dialog>}
  </div>
}
