import { useState } from 'react'
import { metres } from '../inquiries/inquiry-view'
import FabricCloth from './FabricCloth'
import { fabricSpecs, productionLabel, shadeColour, type Fabric } from './types'

const shown = 7

export default function FabricCard({ fabric, onOpen }: { fabric: Fabric; onOpen: (shadeId?: string) => void }) {
  const [shadeId, setShadeId] = useState<string>()
  const shade = fabric.shades.find(item => item.id === shadeId)
  const more = fabric.shades.length - shown
  return <article id={'fabric-' + fabric.id} className="fab-card">
    <div className="fab-cloth"><FabricCloth key={shadeId} fabric={fabric} shades={shade ? [shade] : undefined} cell={11} /></div>
    <div className="fab-label">
      <p className="fab-cycle" data-cycle={fabric.productionCycle}>{productionLabel(fabric.productionCycle)}</p>
      <h3><button type="button" onClick={() => onOpen(shadeId)}>{fabric.fabricName}</button></h3>
      {fabric.compositionText && fabric.compositionText !== fabric.fabricName && <p>{fabric.compositionText}</p>}
      <p>{fabricSpecs(fabric).join(', ')}</p>
      {fabric.shades.length > 0 && <div className="fab-shades" role="group" aria-label={'Shades of ' + fabric.fabricName}>
        {fabric.shades.slice(0, shown).map(item => <button key={item.id} type="button" className="fab-dot" title={item.name} aria-label={item.name} aria-pressed={item.id === shadeId}
          style={{ '--dye': shadeColour(item) } as React.CSSProperties} onClick={() => setShadeId(item.id === shadeId ? undefined : item.id)} />)}
        <span>{shade ? shade.name : more > 0 ? `+${more} more` : ''}</span>
      </div>}
      <div className="fab-foot"><span>From {metres(fabric.minimumOrderQuantity)}{fabric.shades.length > 1 && ' a shade'}</span>
        <span className="inq-button" aria-hidden="true">Get a quote</span></div>
    </div>
  </article>
}
