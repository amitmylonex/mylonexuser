import { clampProgress, loomIntroFrame } from "./scroll-state";
import { clothSurface, paintCones } from "./loom-materials";
import { paintLooseCloth, paintWovenCloth } from "./loom-cloth";
import { paintFeed, warpTop } from "./loom-feed";

const panel = { x: 108, y: 137, width: 464, height: 314 };
const pickCount = 36;
const warpSpacing = 7;

function stroke(ctx: CanvasRenderingContext2D, x: number, y: number, toX: number, toY: number) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(toX, toY);
  ctx.stroke();
}

/*
 * Rendered 3D parts (public/images/landing/loom-parts.webp). `from` is the area in image pixels,
 * `size` is its size in this drawing's units.
 */
const parts = {
  frame: { from: [0, 0, 1700, 1475], size: [680, 590] },
  heddles: { from: [0, 1475, 1250, 65], size: [500, 26] },
  reed: { from: [0, 1540, 1250, 65], size: [500, 26] },
  shuttle: { from: [1270, 1475, 400, 130], size: [80, 26] },
} as const;

function paintPart(ctx: CanvasRenderingContext2D, image: HTMLImageElement, name: keyof typeof parts, x: number, y: number) {
  const { from, size } = parts[name];
  if (image.naturalWidth) ctx.drawImage(image, from[0], from[1], from[2], from[3], x, y, size[0], size[1]);
}

function paintWeave(
  ctx: CanvasRenderingContext2D, loom: HTMLImageElement, cloth: HTMLCanvasElement, weave: number, feed: number, time: number,
) {
  const { x, y, width, height } = panel;
  const picks = weave * pickCount;
  const row = Math.floor(picks);
  const phase = picks - row;
  const traverse = clampProgress(phase / .72);
  const strokeProgress = traverse * traverse * (3 - 2 * traverse);
  const beat = Math.sin(Math.PI * clampProgress((phase - .72) / .28)) ** 2;
  const rowHeight = height / pickCount;
  const pickY = y + rowHeight * row;
  const weftY = pickY + rowHeight * (.8 - beat * .42);
  const leftward = row % 2 === 1;
  const shuttleX = x + width * (leftward ? 1 - strokeProgress : strokeProgress);
  const shed = Math.sin(Math.PI * clampProgress(phase / .88)) * (leftward ? -3 : 3);

  ctx.save();
  ctx.globalAlpha *= clampProgress((feed - .85) / .15);
  const depth = clampProgress((feed - .85) / .15);
  ctx.lineWidth = .8;
  for (let i = 0; i <= width / warpSpacing; i++) {
    const warpX = x + i * warpSpacing;
    ctx.strokeStyle = i % 2 ? "#a8b4c6" : "#e3e8f2";
    ctx.beginPath();
    const end = warpTop + (height + y - warpTop) * depth;
    ctx.moveTo(warpX, warpTop);
    ctx.lineTo(warpX + (i % 2 ? shed : -shed) * depth, Math.min(end, weftY));
    ctx.lineTo(warpX, end);
    ctx.stroke();
    if (depth > .1 && i % 2 === 0) {
      ctx.beginPath();
      ctx.ellipse(warpX, 100 + (i % 4 ? shed : -shed), 1.35, 3, 0, 0, 2 * Math.PI);
      ctx.strokeStyle = "#7788a0";
      ctx.stroke();
    }
  }
  ctx.restore();

  if (weave > 0 && weave < 1) {
    const woven = pickY - y + rowHeight * clampProgress((phase - .72) / .28);
    const press = Math.sin(Math.PI * traverse);
    paintWovenCloth(ctx, cloth, panel, woven, shuttleX, press, time);
  }

  paintPart(ctx, loom, "heddles", 90, 88.7);
  const reedY = Math.min(446, y + height * weave + 18 - beat * 13);
  ctx.strokeStyle = "#4d5a6e";
  ctx.lineWidth = 1;
  stroke(ctx, 97.5, 113, 97.5, reedY);
  stroke(ctx, 582.5, 113, 582.5, reedY);
  paintPart(ctx, loom, "reed", 90, reedY - 6);
  if (weave > 0 && weave < 1) {
    const y = weftY;
    const start = Math.min(shuttleX, leftward ? x + width : x);
    const end = Math.max(shuttleX, leftward ? x + width : x);
    ctx.strokeStyle = "#637b9d";
    ctx.lineWidth = 2.4;
    stroke(ctx, start, y, end, y);
    ctx.strokeStyle = "#dce7f4";
    ctx.lineWidth = .85;
    stroke(ctx, start, y - .45, end, y - .45);
    for (let i = row % 2; i <= width / warpSpacing; i += 2) {
      const crossing = x + i * warpSpacing + (i % 2 ? shed : -shed);
      if (crossing < start || crossing > end) continue;
      ctx.strokeStyle = "#52678255";
      ctx.lineWidth = 3;
      stroke(ctx, crossing, y - 2, crossing, y + 3);
      ctx.strokeStyle = "#f4f6fa";
      ctx.lineWidth = 1.55;
      stroke(ctx, crossing, y - 3, crossing, y + 2);
    }
    paintPart(ctx, loom, "shuttle", shuttleX - 40, y - 13);
  }
}

export function createLoomIntro(section: HTMLElement) {
  const canvas = section.querySelector("canvas");
  const texture = section.querySelector<HTMLImageElement>("[data-loom-texture]");
  const logo = section.querySelector<HTMLImageElement>("[data-loom-logo]");
  const cones = section.querySelector<HTMLImageElement>("[data-loom-cones]");
  const loom = section.querySelector<HTMLImageElement>("[data-loom-parts]");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx || !texture || !logo || !cones || !loom) return;
  let cloth = clothSurface(texture, logo);
  let sources = 0;
  let width = 0, height = 0, ratio = 1;
  let last = -1;
  let current: ReturnType<typeof loomIntroFrame> | undefined;
  let ticking = 0;
  let drawnAt = 0;

  function draw(frame: ReturnType<typeof loomIntroFrame>, time: number) {
    if (!canvas || !ctx || !cones || !loom) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const scale = Math.min((width - 20) / 680, (height - 94) / 668, 1.24);
    if (scale <= 0) return;
    canvas.style.opacity = String(1 - frame.fade);
    const left = (width - 680 * scale) / 2;
    const bottomAligned = height - 55 - 664 * scale;
    const centered = (height - 668 * scale) / 2;
    const top = bottomAligned + (centered - bottomAligned) * frame.machine * .82;

    if (frame.release < 1) {
      ctx.save();
      ctx.translate(left, top);
      ctx.scale(scale, scale);
      ctx.globalAlpha = 1 - frame.release;
      if (frame.machine > 0) {
        ctx.save();
        ctx.globalAlpha *= frame.machine;
        paintPart(ctx, loom, "frame", 0, 40);
        paintWeave(ctx, loom, cloth, frame.weave, frame.feed, time);
        ctx.restore();
      }
      const winding = frame.feed * 20 + frame.weave * 34;
      if (cones.naturalWidth) {
        paintCones(ctx, cones);
        paintFeed(ctx, cones, frame.feed, winding, panel.x, panel.width);
      }
      ctx.restore();
    }

    if (frame.weave === 1) {
      const zoom = 1 + (Math.max(width / panel.width, height / panel.height) * 1.14 / scale - 1) * frame.approach;
      // It keeps coming closer while it fades into the page.
      const closer = zoom * (1 + .4 * frame.handoff);
      const w = panel.width * scale * closer;
      const h = panel.height * scale * closer;
      const center = top + (panel.y + panel.height / 2) * scale;
      const y = center + (height / 2 - center) * frame.approach + Math.sin(frame.release * Math.PI) * 5 * scale;
      const box = { x: (width - w) / 2, y: y - h / 2, width: w, height: h };
      if (frame.release > 0 && frame.approach < 1) {
        ctx.save();
        ctx.shadowColor = "#25375440";
        ctx.shadowBlur = 26 * frame.release * ratio;
        ctx.shadowOffsetY = 14 * frame.release * ratio;
        ctx.fillStyle = "#dfe4ec";
        ctx.fillRect(box.x + 6, box.y + 6, w - 12, h - 12);
        ctx.restore();
      }
      paintLooseCloth(ctx, cloth, box, .35 + frame.release * .65, time);
    }
  }

  // Once there is cloth it keeps breathing while the visitor pauses; nothing runs before or after that.
  const alive = () => !!current && current.weave > 0 && current.progress < 1 && width > 0 && height > 0;
  function tick(now: number) {
    ticking = 0;
    if (!current || !alive()) return;
    if (now - drawnAt > 30) {
      drawnAt = now;
      draw(current, now / 1000);
    }
    ticking = requestAnimationFrame(tick);
  }

  return {
    measure() {
      const bounds = canvas.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      ratio = Math.min(window.devicePixelRatio || 1, 2, 1800 / Math.max(1, width));
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      last = -1;
      ctx.imageSmoothingQuality = "high";
      return height;
    },
    paint(frame: ReturnType<typeof loomIntroFrame>) {
      const loaded = [texture, logo, cones, loom].reduce((bits, image, index) => bits + (image.naturalWidth ? 1 << index : 0), 0);
      if (loaded !== sources) {
        cloth = clothSurface(texture, logo);
        sources = loaded;
        last = -1;
      }
      current = frame;
      if (last === frame.progress || !width || !height || frame.progress === 1) return;
      last = frame.progress;
      drawnAt = performance.now();
      draw(frame, drawnAt / 1000);
      if (!ticking && alive()) ticking = requestAnimationFrame(tick);
    },
    stop() {
      canvas.style.opacity = "";
      cancelAnimationFrame(ticking);
      ticking = 0;
      current = undefined;
      last = -1;
    },
  };
}
