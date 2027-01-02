type Weave = { name: string; repeat: number; scale?: number; warpOver: (x: number, y: number) => boolean; rib?: boolean }

const plain = (x: number, y: number) => (x + y) % 2 === 0
/** Real interlacements: true where the warp (vertical) yarn lies on top of the weft. */
const weaves: [RegExp, Weave][] = [
  [/ripstop/, { name: 'Ripstop', repeat: 8, rib: true, warpOver: plain }],
  [/denim|3[/_]1/, { name: '3/1 twill', repeat: 4, warpOver: (x, y) => (x + y) % 4 !== 0 }],
  [/twill|gabardine|drill|chino/, { name: 'Twill', repeat: 4, warpOver: (x, y) => (x + y) % 4 < 2 }],
  [/satin|sateen/, { name: 'Satin', repeat: 5, warpOver: (x, y) => x !== (y * 2) % 5 }],
  [/oxford|basket|matt/, { name: 'Oxford', repeat: 4, warpOver: (x, y) => ((x >> 1) + (y >> 1)) % 2 === 0 }],
  [/canvas|duck/, { name: 'Canvas', repeat: 2, scale: 1.5, warpOver: plain }],
  [/dobby|jacquard/, { name: 'Dobby', repeat: 8, warpOver: (x, y) => { const d = Math.abs(x - 3.5) + Math.abs(y - 3.5); return d < 3 || d > 5 ? plain(x, y) : true } }],
  [/poplin/, { name: 'Poplin', repeat: 2, scale: .8, warpOver: plain }],
  [/plain|voile|cambric|linen/, { name: 'Plain weave', repeat: 2, warpOver: plain }],
]
const unknown: Weave = { name: 'Woven', repeat: 2, warpOver: plain }

const dyes: [RegExp, string][] = [
  [/navy/i, '#27366b'], [/black/i, '#33353d'], [/white|ivory/i, '#f3f1ea'], [/olive/i, '#737a45'], [/khaki/i, '#b39d6c'], [/beige|cream|sand/i, '#dccdaa'],
  [/brown|chocolate/i, '#76543e'], [/maroon|burgundy|wine/i, '#7c2b3c'], [/red/i, '#c23a3a'], [/pink/i, '#e59aae'], [/orange|rust/i, '#cf6d33'], [/yellow|mustard/i, '#dcb03f'],
  [/teal/i, '#2d7f80'], [/green/i, '#4e9b53'], [/sky/i, '#8fbce0'], [/indigo/i, '#3c4b91'], [/blue/i, '#3e63c8'], [/purple|violet|lavender/i, '#8467b2'], [/gr[ea]y|charcoal/i, '#80858f'],
]
const fibres: [RegExp, string][] = [
  [/denim/i, '#3c4b91'], [/linen|hemp|jute/i, '#cdbb92'], [/wool/i, '#9a938a'], [/silk/i, '#ead9b5'], [/viscose|modal|tencel|lyocell|rayon/i, '#a8cfa6'],
  [/poly|nylon|spandex|lycra|\bpc\b/i, '#8c9cf5'], [/cotton/i, '#ebe5d6'],
]
const match = <T,>(list: [RegExp, T][], text: string) => list.find(([pattern]) => pattern.test(text))?.[1]

export function readWeave(weaveType = '', fabricName = '') {
  return match(weaves, weaveType.toLowerCase()) ?? match(weaves, fabricName.toLowerCase()) ?? unknown
}
export const namedDye = (name: string) => match(dyes, name)
/** The colour asked for when we know it, otherwise a tone that stands for the fibre. */
export function yarnColour(fabricName: string, colour = '') {
  return match(dyes, colour) ?? match(dyes, fabricName) ?? match(fibres, fabricName) ?? '#9ba8f7'
}
