import { clampProgress } from "./scroll-state";
import { conePositions, paintTube, yarnTakeoff } from "./loom-materials";

type Point = { x: number; y: number };

export const guideY = 510;
export const warpTop = 82;

// Shaded side, body and lit edge of each yarn, matching the rendered cones.
const yarnShades = [
  ["#1a2794", "#3f55f2", "#a9b4ff"], ["#0f1c96", "#233DFF", "#8f9dff"],
  ["#3b7d28", "#7AD859", "#d3f5c6"], ["#4c8a39", "#93E077", "#dff8d5"],
  ["#5d6679", "#a4acbd", "#e6eaf1"], ["#8f97a6", "#dfe3ea", "#ffffff"],
];

function curve(points: Point[], control1: Point, control2: Point, end: Point) {
  const start = points[points.length - 1];
  for (let step = 1; step <= 32; step++) {
    const t = step / 32;
    const u = 1 - t;
    points.push({
      x: u ** 3 * start.x + 3 * u * u * t * control1.x + 3 * u * t * t * control2.x + t ** 3 * end.x,
      y: u ** 3 * start.y + 3 * u * u * t * control1.y + 3 * u * t * t * control2.y + t ** 3 * end.y,
    });
  }
}

function trace(points: Point[], progress: number) {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * progress;
  const path = new Path2D();
  path.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < lengths.length; i++) {
    const from = points[i], to = points[i + 1];
    const amount = Math.min(1, remaining / lengths[i]);
    path.lineTo(from.x + (to.x - from.x) * amount, from.y + (to.y - from.y) * amount);
    remaining -= lengths[i];
    if (remaining <= 0) break;
  }
  return path;
}

function paintYarn(ctx: CanvasRenderingContext2D, path: Path2D, index: number, twist: number) {
  const [shade, body, light] = yarnShades[index];
  ctx.setLineDash([]);
  ctx.lineWidth = 1.75;
  ctx.strokeStyle = shade;
  ctx.stroke(path);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = body;
  ctx.stroke(path);
  // Short slanted glints read as the twist of the plies.
  ctx.lineWidth = .5;
  ctx.strokeStyle = light;
  ctx.setLineDash([1.1, 1.3]);
  ctx.lineDashOffset = -twist * .35;
  ctx.stroke(path);
  ctx.setLineDash([]);
}

/** Half of a steel eyelet, so the yarn can pass through it: the far side first, the near side last. */
function paintEyelet(ctx: CanvasRenderingContext2D, x: number, near: boolean) {
  const from = near ? 0 : Math.PI;
  const steel = ctx.createLinearGradient(x - 6, 0, x + 6, 0);
  steel.addColorStop(0, "#6d7a8f");
  steel.addColorStop(.3, near ? "#ffffff" : "#aeb8c7");
  steel.addColorStop(.62, "#97a3b5");
  steel.addColorStop(1, "#4d596d");
  ctx.beginPath();
  ctx.ellipse(x, guideY, 5, 2.5, 0, from, from + Math.PI);
  ctx.lineWidth = 2.1;
  ctx.strokeStyle = "#46526680";
  ctx.stroke();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = steel;
  ctx.stroke();
}

export function paintFeed(
  ctx: CanvasRenderingContext2D, cones: HTMLImageElement, feed: number, winding: number, warpStart: number, warpWidth: number,
) {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  conePositions.forEach((x, index) => {
    const start = yarnTakeoff(index, winding);
    const side = index < 3 ? 48 + index * 7 : 632 - (5 - index) * 7;
    const inlet = warpStart + (index + .5) * warpWidth / conePositions.length;
    const lift = Math.sin(winding * .24 + index) * (4 - feed * 2.5);
    // The yarn balloons outwards as it circles, then gathers into the eyelet.
    const swing = start.x + (start.x - x) * .16;
    const balloon = [{ x: start.x, y: start.y }];
    curve(balloon, { x: swing, y: start.y - 13 }, { x: x + (start.x - x) * .3, y: 524 }, { x, y: guideY });
    const route = [{ x, y: guideY }];
    curve(route, { x, y: 469 }, { x: side, y: 495 }, { x: side, y: 419 });
    curve(route, { x: side + lift, y: 340 }, { x: side + lift * .6, y: 176 }, { x: side, y: 108 });
    curve(route, { x: side, y: 53 }, { x: inlet, y: 64 }, { x: inlet, y: warpTop });
    const progress = clampProgress((feed - index * .016) / (.86 - index * .016));

    paintEyelet(ctx, x, false);
    if (start.lying.length > 1) {
      const lying = new Path2D();
      start.lying.forEach((point, step) => step ? lying.lineTo(point.x, point.y) : lying.moveTo(point.x, point.y));
      ctx.save();
      ctx.translate(.7, 1.1);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = "#0b143038";
      ctx.stroke(lying);
      ctx.restore();
      paintYarn(ctx, lying, index, winding);
    }
    paintYarn(ctx, trace(balloon, 1), index, winding);
    if (start.behind) paintTube(ctx, cones, index);
    if (progress > 0) paintYarn(ctx, trace(route, progress), index, winding);
    paintEyelet(ctx, x, true);
  });
  ctx.restore();
}
