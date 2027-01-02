import { useId } from 'react'
import { readWeave, yarnColour } from './weave'

const shade = (colour: string, amount: number, towards = '#000') => `color-mix(in srgb, ${colour} ${100 - amount}%, ${towards})`

/** Draws the cloth from its real interlacement, so a twill reads as a twill and a satin as a satin. */
export default function WeaveSwatch({ fabricName, weaveType, colour, dye, cell, className }: {
  fabricName: string; weaveType?: string; colour?: string; dye?: string; cell: number; className: string
}) {
  const id = useId()
  const weave = readWeave(weaveType, fabricName)
  const warp = dye ?? yarnColour(fabricName, colour)
  const weft = shade(warp, 24, '#fff')
  const size = cell * (weave.scale ?? 1)
  return <svg aria-hidden="true" className={className}>
    <defs><pattern id={id} width={weave.repeat} height={weave.repeat} patternUnits="userSpaceOnUse" patternTransform={`scale(${size})`}>
      <rect width={weave.repeat} height={weave.repeat} style={{ fill: shade(warp, 48) }} />
      {Array.from({ length: weave.repeat ** 2 }, (_, index) => {
        const x = index % weave.repeat
        const y = Math.floor(index / weave.repeat)
        const over = weave.warpOver(x, y)
        const rib = weave.rib && (x === 0 || y === 0)
        const fill = rib ? shade(warp, 30, '#fff') : over ? warp : weft
        return over ? <g key={index}><rect x={x + .07} y={y - .02} width=".86" height="1.04" style={{ fill }} /><rect x={x + .22} y={y - .02} width=".2" height="1.04" fill="#fff" opacity=".2" /></g> :
          <g key={index}><rect x={x - .02} y={y + .07} width="1.04" height=".86" style={{ fill }} /><rect x={x - .02} y={y + .22} width="1.04" height=".2" fill="#fff" opacity=".24" /></g>
      })}
    </pattern></defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
}
