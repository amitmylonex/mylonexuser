import { clampProgress } from "./scroll-state";

export function journeyProgress(scrollY: number, start: number, end: number) {
  return clampProgress((scrollY - start) / Math.max(1, end - start));
}

function ramp(value: number, start: number, end: number) {
  return clampProgress((value - start) / (end - start));
}

function ease(value: number, start: number, end: number) {
  const t = ramp(value, start, end);
  return t * t * (3 - 2 * t);
}

const arrivals = [[.39, .46], [.6, .67], [.81, .88]] as const;

export function journeyFrame(value: number) {
  const progress = clampProgress(value);
  const pieces = arrivals.map(([start, end]) => ({
    travel: ease(progress, start, end),
    reveal: ease(progress, end - .022, end),
  }));
  return {
    progress,
    warp: ramp(progress, 0, .12),
    weft: ramp(progress, .015, .12),
    weave: ramp(progress, .085, .195),
    threads: 1 - ease(progress, .2, .255),
    cloth: ease(progress, .2, .245),
    ripple: ease(progress, .21, .27),
    phase: (progress - .21) * 52,
    drop: ease(progress, .28, .325),
    split: ease(progress, .335, .37),
    pieces,
    stage: pieces.reduce((active, piece, index) => piece.reveal >= .98 ? index : active, -1),
  };
}
