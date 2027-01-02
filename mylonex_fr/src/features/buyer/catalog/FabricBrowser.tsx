import { useEffect, useRef, useState } from 'react'
import { usePortalData } from '../../../shared/session/rfq-api'
import { InquiryPlaceholder } from '../InquirySkeleton'
import CollectionCard from './CollectionCard'
import FabricCard from './FabricCard'
import FabricHero from './FabricHero'
import QuoteSheet from './QuoteSheet'
import { browseUrl, fabricParams, productionTypes, readBrowseState, type BrowseResult, type BrowseState, type Collection, type Fabric } from './types'
import '../inquiries/inquiries.css'
import './fabrics.css'

export default function FabricBrowser({ phone }: { phone?: string }) {
  const [state, setState] = useState(readBrowseState)
  const [shelfPage, setShelfPage] = useState(1)
  const shelf = usePortalData<BrowseResult>('/buyer/fabrics?' + new URLSearchParams({ mode: 'collection', type: 'all', page: String(shelfPage) }))
  const { data, error, loading, refresh } = usePortalData<BrowseResult>('/buyer/fabrics?' + fabricParams(state))
  const collections = (shelf.data?.items ?? []) as Collection[]
  const fabrics = (data?.items ?? []) as Fabric[]
  const collectionName = state.collectionId && (data?.collection?.id === state.collectionId ? data.collection.name : collections.find(item => item.id === state.collectionId)?.name)
  const results = useRef<HTMLElement>(null)

  // Links from elsewhere point at #fabric-<id>; open that fabric once it has loaded.
  const [open, setOpen] = useState<{ id: string; shadeId?: string } | undefined>(() => {
    const id = decodeURIComponent(window.location.hash).match(/^#fabric-(.+)$/)?.[1]
    return id ? { id } : undefined
  })
  const pushed = useRef(false)
  const openFabric = open && fabrics.find(fabric => fabric.id === open.id)

  function change(next: BrowseState) {
    setState(next)
    window.history.replaceState(null, '', browseUrl(next))
  }
  function openSheet(id: string, shadeId?: string) {
    window.history.pushState({ fabricSheet: true }, '')
    pushed.current = true
    setOpen({ id, shadeId })
  }
  function closeSheet() {
    if (pushed.current) window.history.back()
    else setOpen(undefined)
  }
  useEffect(() => {
    // Capture runs before the router, so the phone's back button closes the sheet instead of reloading the page.
    const pop = (event: PopStateEvent) => {
      if (pushed.current) {
        event.stopImmediatePropagation()
        pushed.current = false
        setOpen(undefined)
      } else setState(readBrowseState())
    }
    window.addEventListener('popstate', pop, { capture: true })
    return () => window.removeEventListener('popstate', pop, { capture: true })
  }, [])

  const filtered = state.type !== 'all' || Boolean(state.collectionId)
  const turn = (page: number) => { change({ ...state, page }); results.current?.scrollIntoView() }

  return <div className="inq fab">
    <FabricHero />
    {(collections.length > 0 || Boolean(state.collectionId)) && <section aria-labelledby="collections-heading">
      <h2 id="collections-heading">Collections</h2>
      <div className="fab-shelf">
        <CollectionCard selected={!state.collectionId} onOpen={() => change({ type: state.type, page: 1 })} />
        {collections.map(item => <CollectionCard key={item.id} item={item} selected={state.collectionId === item.id} onOpen={() => change({ type: state.type, collectionId: item.id, page: 1 })} />)}
      </div>
      {shelf.data && shelf.data.totalPages > 1 && <nav className="fab-pages" aria-label="Collection pages">
        <button type="button" className="inq-button" disabled={shelfPage <= 1} onClick={() => setShelfPage(shelfPage - 1)}>Previous</button>
        <span>{shelfPage} of {shelf.data.totalPages}</span>
        <button type="button" className="inq-button" disabled={shelfPage >= shelf.data.totalPages} onClick={() => setShelfPage(shelfPage + 1)}>Next</button>
      </nav>}
    </section>}
    <section ref={results} className="scroll-mt-24" aria-labelledby="results-heading">
      <div className="fab-tools">
        <div><h2 id="results-heading">{collectionName || (state.collectionId ? 'Collection' : 'All fabrics')}</h2>
          <p role="status">{loading ? data ? 'Updating…' : 'Loading fabrics…' : error ? 'Fabrics unavailable' : data ? `${data.total} ${data.total === 1 ? 'fabric' : 'fabrics'}${fabrics.some(fabric => !fabric.imageUrls?.length) ? '. Those without a photo show a drawing of their weave.' : ''}` : ''}</p></div>
        <div className="inq-filters" role="group" aria-label="Production status">{productionTypes.map(([type, label]) =>
          <button key={type} type="button" aria-pressed={state.type === type} onClick={() => change({ ...state, type, page: 1 })}>{label}</button>)}</div>
      </div>
      {error && <p role="alert" className="fab-error">{error} <button type="button" className="underline" onClick={refresh}>Retry</button>
        {filtered && <> <button type="button" className="underline" onClick={() => change({ type: 'all', page: 1 })}>Show all fabrics</button></>}</p>}
      {loading && !data && <div className="fab-grid">{[0, 1, 2].map(index => <InquiryPlaceholder key={index} className="h-96 !rounded-2xl" />)}</div>}
      {!error && data && (fabrics.length ? <div className="fab-grid" aria-busy={loading}>
        {fabrics.map(fabric => <FabricCard key={fabric.id} fabric={fabric} onOpen={shadeId => openSheet(fabric.id, shadeId)} />)}
      </div> : !loading && <div className="fab-empty">
        <h3>{filtered ? 'No fabrics match this filter' : 'No fabrics are listed yet'}</h3>
        <p>Tell us what you need and we will look for it.</p>
        <div><a className="inq-button inq-button-blue" href="/buyer/inquiries/new">Send your own specification</a>
          {filtered && <button type="button" className="inq-button" onClick={() => change({ type: 'all', page: 1 })}>Show all fabrics</button>}</div>
      </div>)}
      {data && data.totalPages > 1 && <nav className="fab-pages" aria-label="Fabric pages">
        <button type="button" className="inq-button" disabled={state.page <= 1} onClick={() => turn(state.page - 1)}>Previous</button>
        <span>{state.page} of {data.totalPages}</span>
        <button type="button" className="inq-button" disabled={state.page >= data.totalPages} onClick={() => turn(state.page + 1)}>Next</button>
      </nav>}
    </section>
    {openFabric && <QuoteSheet key={openFabric.id} fabric={openFabric} shadeId={open.shadeId} phone={phone} onClose={closeSheet} />}
  </div>
}
