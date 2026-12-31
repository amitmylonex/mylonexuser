/** Geometry, movement and drawing for the sewing thread that runs down the landing page. */

/** One step along the thread. x/y is where it rests; ox/oy is how far it is pushed from there. */
type Point = { x: number; y: number; ox: number; oy: number; vx: number; vy: number; fuzz: number; hidden: boolean; sewn: boolean };
/** At page depth `depth` the needle has reached point `index`. */
type Key = { depth: number; index: number };
type Seam = { y: number; from: number; to: number; holes: number[] };
export type Thread = { width: number; height: number; points: Point[]; keys: Key[]; seams: Seam[] };
export type Crossing = { top: number; sewn: boolean };

type Spot = [x: number, y: number];
type Placed = { x: number; y: number; tx: number; ty: number };

const STEP = 4;
const HALF_TWIST = 5;
const STITCH = 7;
// One full twist, so that every stitch looks alike.
const STITCH_AND_GAP = HALF_TWIST * 2;
const CORNER = 46;
const PUSH_RADIUS = 48;
const NEEDLE_LENGTH = 54;
const yarns = [
  { shade: "#2f6a1f", body: "#7AD859", light: "#d3f5c6" },
  { shade: "#0f1c96", body: "#233DFF", light: "#9dabff" },
];

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function curve(out: Spot[], from: Spot, a: Spot, b: Spot, to: Spot, steps = 60) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    const at = (axis: 0 | 1) => u * u * u * from[axis] + 3 * u * u * t * a[axis] + 3 * u * t * t * b[axis] + t * t * t * to[axis];
    out.push([at(0), at(1)]);
  }
}

/** Lays the thread down the margins, sewing or hanging across the empty space at the top of each section. */
export function layThread(width: number, height: number, inset: number, start: number, crossings: Crossing[], viewport: number): Thread {
  const sides = [inset, width - inset];
  const line: Spot[] = [[-40, start]];
  curve(line, [-40, start], [-10, start + 40], [inset, start + 90], [inset, start + 190]);
  const down = (x: number, to: number) => {
    const from = line[line.length - 1][1];
    // The slack fades out at both ends so that it meets the curves cleanly.
    for (let y = from + 12; y < to; y += 12) {
      const ease = Math.min(1, (y - from) / 160, (to - y) / 160);
      line.push([x + Math.sin(y / 170) * Math.min(6, inset * .28) * ease, y]);
    }
    line.push([x, to]);
  };
  const marks: { top: number; from: number; to: number; sewn: boolean }[] = [];
  let side = 0;
  for (const { top, sewn } of crossings) {
    const here = sides[side], there = sides[1 - side], way = there > here ? 1 : -1;
    if (top - 60 <= line[line.length - 1][1]) continue;
    const from = line.length;
    if (sewn) {
      down(here, top - CORNER);
      curve(line, [here, top - CORNER], [here, top - 12], [here + way * 12, top], [here + way * CORNER, top]);
      line.push([there - way * CORNER, top]);
      curve(line, [there - way * CORNER, top], [there - way * 12, top], [there, top + 12], [there, top + CORNER]);
    } else {
      down(here, top - 34);
      const a: Spot = [here + way * 130, top + 58], b: Spot = [there - way * 130, top + 58];
      curve(line, [here, top - 34], [here, top + 34], [here + way * 40, top + 52], a);
      curve(line, a, [a[0] + way * width * .28, top + 58 + width * .013], [b[0] - way * width * .28, top + 58 + width * .013], b, 120);
      curve(line, b, [there - way * 40, top + 52], [there, top + 62], [there, top + 128]);
    }
    marks.push({ top, from, to: line.length - 1, sewn });
    side = 1 - side;
  }
  down(sides[side], Math.max(line[line.length - 1][1] + 20, height - 170));
  const [lastX, lastY] = line[line.length - 1], out = side ? 1 : -1;
  curve(line, [lastX, lastY], [lastX, lastY + 80], [lastX + out * 20, height - 40], [lastX + out * (inset + 70), height]);

  // Walk the line in equal steps, so the twist and the stitches stay even.
  const points: Point[] = [];
  const reached: number[] = [0];
  const add = (x: number, y: number) => points.push({
    x, y, ox: 0, oy: 0, vx: 0, vy: 0, fuzz: (Math.sin(points.length * 12.9898) * 43758.5453) % 1, hidden: false, sewn: false,
  });
  add(line[0][0], line[0][1]);
  let left = STEP;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], length = Math.hypot(bx - ax, by - ay);
    while (left <= length) {
      add(ax + (bx - ax) * left / length, ay + (by - ay) * left / length);
      left += STEP;
    }
    left -= length;
    reached.push(points.length - 1);
  }

  const seams: Seam[] = [];
  const indexAt = (y: number, from: number, to: number) => {
    let i = from;
    while (i < to && points[i].y < y) i++;
    return i;
  };
  // Side to side is far longer than top to bottom, so each crossing gets part of a screen of scrolling to itself.
  const keys: Key[] = [{ depth: start, index: 0 }];
  let last = 0;
  marks.forEach(({ top, from, to, sewn }, order) => {
    const flat = points.findIndex((point, i) => i >= last && point.y >= top - CORNER);
    const first = Math.max(flat, last), done = reached[to];
    const next = marks[order + 1] ? marks[order + 1].top - 80 : height;
    const crossed = Math.min(top + viewport * .34, next - 40);
    keys.push({ depth: top - 60, index: first }, { depth: crossed, index: done });
    const caughtUp = crossed + viewport * .5;
    if (caughtUp < next - 60) keys.push({ depth: caughtUp, index: indexAt(caughtUp, done, points.length - 1) });
    last = done;
    if (!sewn) return;
    const straight: number[] = [];
    for (let i = Math.max(0, reached[from]); i <= done; i++) if (Math.abs(points[i].y - top) < .01) straight.push(i);
    if (straight.length < STITCH_AND_GAP * 2) return;
    const a = straight[0], stitches = Math.floor((straight.length - STITCH) / STITCH_AND_GAP), holes: number[] = [];
    for (let i = first; i <= done; i++) points[i].sewn = true;
    for (let s = 0; s < stitches; s++) {
      const hole = a + s * STITCH_AND_GAP + STITCH, back = a + (s + 1) * STITCH_AND_GAP;
      for (let i = hole; i < back; i++) points[i].hidden = true;
      holes.push(hole - 1, back);
    }
    seams.push({ y: top, from: a, to: straight[straight.length - 1], holes });
  });
  keys.push({ depth: height, index: points.length - 1 });
  return { width, height, points, keys, seams };
}

/** How far along the thread the needle should be when the page has been read to `depth`. */
export function needleAt({ keys }: Thread, depth: number) {
  if (depth <= keys[0].depth) return 0;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (depth <= b.depth) return a.index + (b.index - a.index) * clamp((depth - a.depth) / Math.max(1, b.depth - a.depth), 0, 1);
  }
  return keys[keys.length - 1].index;
}

/** The runs of thread between two page depths, up to the needle. */
function runsIn({ points }: Thread, top: number, bottom: number, end: number) {
  const runs: [number, number][] = [];
  let from = -1;
  for (let i = 0; i <= end; i++) {
    const inside = points[i].y > top && points[i].y < bottom;
    if (inside && from < 0) from = i;
    if (!inside && from >= 0) { runs.push([from, i - 1]); from = -1; }
  }
  if (from >= 0) runs.push([from, end]);
  return runs;
}

/** Moves the visible thread by one tick. Returns how much it is still moving. */
export function moveThread(thread: Thread, top: number, bottom: number, end: number, mouse: Spot | null) {
  const { points } = thread;
  let movement = 0;
  for (const [a, b] of runsIn(thread, top, bottom, end)) {
    for (let i = Math.max(1, a); i <= Math.min(b, points.length - 2); i++) {
      const p = points[i], before = points[i - 1], after = points[i + 1];
      if (p.sewn) continue;
      let fx = (before.ox + after.ox - 2 * p.ox) * .42 - p.ox * .012;
      let fy = (before.oy + after.oy - 2 * p.oy) * .42 - p.oy * .012;
      if (mouse) {
        const dx = p.x + p.ox - mouse[0], dy = p.y + p.oy - mouse[1], distance = Math.hypot(dx, dy) || 1;
        if (distance < PUSH_RADIUS) {
          const push = (1 - distance / PUSH_RADIUS) * 1.4;
          fx += dx / distance * push;
          fy += dy / distance * push;
        }
      }
      p.vx = (p.vx + fx) * .94;
      p.vy = (p.vy + fy) * .94;
    }
    for (let i = Math.max(1, a); i <= Math.min(b, points.length - 2); i++) {
      const p = points[i];
      if (p.sewn) continue;
      p.ox += p.vx;
      p.oy += p.vy;
      movement = Math.max(movement, Math.abs(p.vx), Math.abs(p.vy));
    }
  }
  return movement;
}

/** The point nearest to the mouse and its distance, among the drawn ones. */
export function nearest({ points }: Thread, [x, y]: Spot, end: number) {
  let index = 0, distance = Infinity;
  for (let i = 0; i <= end; i++) {
    if (Math.abs(points[i].y - y) > 80) continue;
    const away = Math.hypot(points[i].x + points[i].ox - x, points[i].y + points[i].oy - y);
    if (away < distance) { distance = away; index = i; }
  }
  return { index, distance };
}

/** Plucks the thread like a string: it is kicked sideways and left to settle. */
export function pluck({ points }: Thread, index: number) {
  const a = points[Math.max(0, index - 2)], b = points[Math.min(points.length - 1, index + 2)];
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  for (let i = Math.max(1, index - 16); i <= Math.min(points.length - 2, index + 16); i++) {
    if (points[i].sewn) continue;
    const kick = Math.cos((i - index) / 17 * Math.PI / 2) * 6;
    points[i].vx -= (b.y - a.y) / length * kick;
    points[i].vy += (b.x - a.x) / length * kick;
  }
}

function place(points: Point[], i: number): Placed {
  const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
  const tx = b.x + b.ox - a.x - a.ox, ty = b.y + b.oy - a.y - a.oy, length = Math.hypot(tx, ty) || 1;
  return { x: p.x + p.ox, y: p.y + p.oy, tx: tx / length, ty: ty / length };
}

function stroke(g: CanvasRenderingContext2D, line: Spot[], color: string, width: number, dash: number[] = []) {
  g.beginPath();
  line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = color;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.stroke();
}

/** Two yarns wrapped around each other. The yarn at the back of each half twist is drawn first. */
function drawRun(g: CanvasRenderingContext2D, points: Point[], a: number, b: number, tipped: boolean, startsInHole: boolean, endsInHole: boolean) {
  if (b - a < 1) return;
  const spots: Placed[] = [];
  for (let i = a; i <= b; i++) spots.push(place(points, i));
  const spread = (i: number) => {
    let width = 1;
    if (startsInHole) width = Math.min(width, (i - a) / 2 + .1);
    if (endsInHole) width = Math.min(width, (b - i) / 2 + .1);
    if (tipped) width = Math.min(width, (b - i) / 8 + .12);
    return width * 2.3;
  };
  g.lineJoin = "round";
  g.lineCap = "round";
  stroke(g, spots.map(({ x, y }): Spot => [x + 1.6, y + 3]), "rgba(6, 14, 48, .16)", 7);
  g.lineCap = "butt";
  for (let i = a; i < b; i++) {
    if (i % 4) continue;
    const { x, y, tx, ty } = spots[i - a], { fuzz } = points[i];
    const out = Math.sign(fuzz) * (4.5 + Math.abs(fuzz) * 3.5);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x - ty * out, y + tx * out, x - ty * out + tx * 5, y + tx * out + ty * 5);
    g.globalAlpha = .45;
    g.strokeStyle = yarns[i / 4 % 2].body;
    g.lineWidth = .6;
    g.setLineDash([]);
    g.stroke();
    g.globalAlpha = 1;
  }
  for (let half = Math.floor(a / HALF_TWIST); half * HALF_TWIST < b; half++) {
    const from = Math.max(a, half * HALF_TWIST - .5), to = Math.min(b, (half + 1) * HALF_TWIST + .5);
    for (const yarn of half % 2 ? [0, 1] : [1, 0]) {
      const line: Spot[] = [];
      for (let i = from; ; i = Math.min(to, i + .5)) {
        const low = Math.floor(i) - a, p = spots[low], q = spots[Math.min(spots.length - 1, low + 1)], t = i - Math.floor(i);
        const off = Math.sin(i * Math.PI / HALF_TWIST + (yarn ? 0 : Math.PI)) * spread(i);
        line.push([p.x + (q.x - p.x) * t - p.ty * off, p.y + (q.y - p.y) * t + p.tx * off]);
        if (i >= to) break;
      }
      stroke(g, line, yarns[yarn].shade, 6);
      stroke(g, line, yarns[yarn].body, 4.7);
      stroke(g, line, yarns[yarn].light, 1.3, [2, 2.2]);
    }
  }
}

function drawNeedle(g: CanvasRenderingContext2D, { x, y, tx, ty }: Placed) {
  g.save();
  g.translate(x, y);
  g.rotate(Math.atan2(ty, tx));
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(-6, 0);
  g.quadraticCurveTo(-4, -3.8, 8, -2.8);
  g.lineTo(NEEDLE_LENGTH, 0);
  g.lineTo(8, 2.8);
  g.quadraticCurveTo(-4, 3.8, -6, 0);
  const steel = g.createLinearGradient(0, -4, 0, 4);
  steel.addColorStop(0, "#f7f9fd");
  steel.addColorStop(.45, "#c3cbdb");
  steel.addColorStop(1, "#76829f");
  g.fillStyle = steel;
  g.fill();
  g.strokeStyle = "#56627f";
  g.lineWidth = .8;
  g.stroke();
  g.beginPath();
  g.ellipse(3.5, 0, 5.5, 1.2, 0, 0, Math.PI * 2);
  g.fillStyle = yarns[1].body;
  g.fill();
  g.restore();
}

/** Draws the part between two page depths. The context must already be moved to page coordinates. */
export function drawThread(g: CanvasRenderingContext2D, thread: Thread, top: number, bottom: number, progress: number, needle: boolean) {
  const { points, seams } = thread;
  const end = clamp(Math.floor(progress), 0, points.length - 1);
  if (end < 1) return;
  for (const seam of seams) {
    if (seam.y < top || seam.y > bottom) continue;
    g.fillStyle = "rgba(6, 14, 48, .55)";
    for (const hole of seam.holes) {
      if (hole > end) break;
      g.beginPath();
      g.ellipse(points[hole].x, seam.y, 3, 2.2, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (const [a, b] of runsIn(thread, top, bottom, end)) {
    let from = a;
    for (let i = a; i <= b + 1; i++) {
      if (i <= b && !points[i].hidden) continue;
      if (i > from) drawRun(g, points, from, i - 1, needle && i - 1 === end, from > a, i <= b);
      from = i + 1;
    }
  }
  if (!needle || end >= points.length - 2) return;
  // Glide between two points, so the needle does not move in small jumps.
  const tip = place(points, end), next = place(points, end + 1), t = progress - end;
  tip.x += (next.x - tip.x) * t;
  tip.y += (next.y - tip.y) * t;
  g.save();
  const seam = seams.find(({ from, to }) => end >= from - 2 && end <= to);
  if (seam) {
    // While sewing, the needle dips under the cloth wherever the thread does.
    g.beginPath();
    const ahead = Math.min(points.length - 1, end + Math.ceil(NEEDLE_LENGTH / STEP) + 2);
    for (let i = Math.max(0, end - 3); i <= ahead; i++) {
      if (!points[i].hidden) g.rect(points[i].x - STEP / 2 - .3, points[i].y - 30, STEP + .6, 60);
    }
    g.clip();
  }
  drawNeedle(g, tip);
  g.restore();
}
