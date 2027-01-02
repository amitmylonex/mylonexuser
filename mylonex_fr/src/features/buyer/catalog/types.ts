import { namedDye } from '../inquiries/weave'

export type Shade = { id: string; name: string; colorHex?: string; millCode?: string; imageUrl?: string }
export type Fabric = { compositionText?: string; productionCycle?: string; gsm?: number; widthInches?: string | null; weaveType?: string; imageUrls?: string[]; id: string; fabricName: string; minimumOrderQuantity: number; supplier: { companyName: string }; shades: Shade[] }
export type Collection = { id: string; name: string; imageUrl: string | null; supplier: { companyName: string; city: string | null }
  _count: { catalogEntries: number }; catalogEntries: { imageUrls: string[]; productionCycle: string; gsm: number; widthInches: string | null; minimumOrderQuantity: number; leadTimeDays: number }[] }
export type BrowseResult = { mode: 'collection' | 'fabric'; items: (Fabric | Collection)[]; total: number; page: number; pageSize: number; totalPages: number; collection?: { id: string; name: string } | null }
export const productionTypes = [['all', 'All'], ['ready_stock', 'Ready Stock'], ['running_production', 'Running Production'], ['made_to_order', 'Made to Order']] as const
export type ProductionType = typeof productionTypes[number][0]
export type BrowseState = { type: ProductionType; page: number; collectionId?: string }
export function readBrowseState(): BrowseState {
  const params = new URLSearchParams(window.location.search)
  const type = productionTypes.find(([key]) => key === params.get('type'))?.[0] || 'all'
  const rawPage = Number(params.get('page'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 10000 ? rawPage : 1
  const collectionId = params.get('collectionId') || undefined
  return { type, page, ...(collectionId ? { collectionId } : {}) }
}
export function fabricParams(state: BrowseState) {
  return new URLSearchParams({ mode: 'fabric', type: state.type, page: String(state.page), ...(state.collectionId ? { collectionId: state.collectionId } : {}) }).toString()
}
/** Only what differs from the default view goes in the address bar. */
export function browseUrl({ type, page, collectionId }: BrowseState) {
  const params = new URLSearchParams({ ...(type !== 'all' ? { type } : {}), ...(page > 1 ? { page: String(page) } : {}), ...(collectionId ? { collectionId } : {}) })
  return '/buyer/fabrics' + (params.size ? '?' + params : '')
}
export const productionLabel = (cycle?: string) => productionTypes.find(([key]) => key === cycle)?.[1]
export function fabricSpecs({ gsm, widthInches, weaveType }: Fabric) {
  const weave = weaveType ? weaveType.charAt(0).toUpperCase() + weaveType.slice(1).replace(/_(\d)_(\d)$/, ' $1/$2').replaceAll('_', ' ') : ''
  return [gsm ? gsm + ' GSM' : '', widthInches ? Number(widthInches) + '″ wide' : '', weave].filter(Boolean)
}
/** The mill's own shade colour when it is on file, else the colour its name describes. */
export const shadeColour = (shade: Shade) => shade.colorHex ?? namedDye(shade.name)
