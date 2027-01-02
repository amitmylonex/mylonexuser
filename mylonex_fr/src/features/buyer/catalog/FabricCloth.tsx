import { useState } from 'react'
import WeaveSwatch from '../inquiries/WeaveSwatch'
import { shadeColour, type Fabric, type Shade } from './types'

/** A photo when the mill supplied one; otherwise the cloth drawn from its weave, in the chosen shades. */
export default function FabricCloth({ fabric, shades = [], cell }: { fabric: Fabric; shades?: Shade[]; cell: number }) {
  const [broken, setBroken] = useState<string>()
  const photo = (shades.length === 1 ? shades[0].imageUrl : undefined) ?? fabric.imageUrls?.[0]
  if (photo && photo !== broken) return <img className="fab-photo" src={photo} alt={'Photo of ' + fabric.fabricName} loading="lazy" onError={() => setBroken(photo)} />
  const bands = shades.length ? shades.slice(0, 8).map(shade => ({ id: shade.id, dye: shadeColour(shade) })) : [{ id: 'natural', dye: undefined }]
  return <span className="fab-bands">{bands.map(({ id, dye }) =>
    <WeaveSwatch key={id} className="fab-weave" cell={cell} dye={dye} fabricName={`${fabric.fabricName} ${fabric.compositionText ?? ''}`} weaveType={fabric.weaveType} />)}</span>
}
