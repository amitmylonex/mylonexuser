import { clampProgress } from "./scroll-state";
import { mix, type JourneyBox } from "./journey-geometry";
import type { journeyFrame } from "./journey-state";

const warpCount = 29;
const weftCount = 19;

/*
 * Rendered 3D yarn (public/images/landing/journey-weave.webp), `cell` image pixels per yarn:
 * the finished weave, five loose warp yarns to its right and four loose weft yarns below it.
 * Yarns run `margin` cells past the outer crossings. Change these only together with the image.
 */
const cell = 46;
const margin = .9;
const weave = { width: 1394, height: 934 };
const warpSprite = (column: number) => weave.width + cell * (column < 2 ? 0 : column % 4 + 1);
const weftSprite = (row: number) => weave.height + cell * ((row + 1) % 4);

type Point = { x: number; y: number };

/** Bends a loose yarn along a curve. The rendered end of the yarn always leads. */
function paintFeed(
  ctx: CanvasRenderingContext2D, image: HTMLImageElement, sprite: number, from: Point, to: Point,
  amount: number, thickness: number, vertical: boolean,
) {
  const steps = Math.max(4, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * amount / 7));
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const t = amount * step / steps;
    const curve = t * t * (3 - 2 * t);
    return { x: mix(from.x, to.x, vertical ? curve : t), y: mix(from.y, to.y, vertical ? t : curve), t };
  });
  // Once it reaches the cloth it runs straight in, so leave out the tapered tip.
  let tail = (vertical ? weave.height : weave.width) - (amount === 1 ? cell * 1.2 : 0);
  for (let step = steps; step > 0; step--) {
    const start = points[step - 1], end = points[step];
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    // Yarn further from the cloth is further from the viewer, so it is thinner.
    const width = thickness * mix(.42, 1, (start.t + end.t) / 2);
    const source = Math.min(tail, length / width * cell);
    const angle = Math.atan2(end.y - start.y, end.x - start.x) - (vertical ? Math.PI / 2 : 0);
    tail -= source;
    if (tail < cell) tail += Math.floor((vertical ? weave.height : weave.width) * .6);
    ctx.save();
    ctx.translate(start.x, start.y);
    ctx.rotate(angle);
    if (vertical) ctx.drawImage(image, sprite, tail, cell, source, -width / 2, -.4, width, length + .8);
    else ctx.drawImage(image, tail, sprite, source, cell, -.4, -width / 2, length + .8, width);
    ctx.restore();
  }
}

export function createLoomPainter(image: HTMLImageElement) {
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  let painted = "";

  /** The yarns coming in from the edges. Kept as a picture once they have all arrived. */
  function paintFeeds(
    ctx: CanvasRenderingContext2D, box: JourneyBox, stageWidth: number, stageHeight: number, frame: ReturnType<typeof journeyFrame>,
  ) {
    if (!layerCtx) return;
    const ratio = ctx.getTransform().a;
    const dx = box.width / (warpCount - 1);
    const dy = box.height / (weftCount - 1);
    const warpEntrance = (column: number) => clampProgress((frame.warp / .64 - (column % 5) * .02) / .92);
    const weftEntrance = (row: number) => clampProgress((frame.weft * 1.65 - (row % 4) * .028) / .9);
    const arrived = frame.warp >= .64 && frame.weft >= .61;
    const key = `${arrived || `${frame.warp} ${frame.weft}`} ${stageWidth} ${stageHeight} ${ratio}`;
    if (key !== painted) {
      painted = key;
      const width = Math.max(1, Math.round(stageWidth * ratio));
      const height = Math.max(1, Math.round(stageHeight * ratio));
      if (layer.width !== width || layer.height !== height) {
        layer.width = width;
        layer.height = height;
      }
      layerCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
      layerCtx.imageSmoothingQuality = "high";
      layerCtx.clearRect(0, 0, stageWidth, stageHeight);
      const top = box.y - margin * dy + 2;
      const left = box.x - margin * dx + 2;
      for (let column = 0; column < warpCount; column++) {
        const amount = warpEntrance(column);
        if (amount > 0) paintFeed(layerCtx, image, warpSprite(column),
          { x: stageWidth * mix(.04, .98, column / (warpCount - 1)), y: -4 }, { x: box.x + dx * column, y: top }, amount, dx, true);
      }
      for (let row = 0; row < weftCount; row++) {
        const amount = weftEntrance(row);
        if (amount > 0) paintFeed(layerCtx, image, weftSprite(row),
          { x: -4, y: stageHeight * mix(.04, .86, row / (weftCount - 1)) }, { x: left, y: box.y + dy * row }, amount, dy, false);
      }
      // They emerge from the dark at the edges of the stage.
      layerCtx.globalCompositeOperation = "destination-in";
      for (const [toX, toY] of [[0, top * .8], [left * .8, 0]]) {
        const fade = layerCtx.createLinearGradient(0, 0, toX, toY);
        fade.addColorStop(0, "#0000");
        fade.addColorStop(.45, "#0008");
        fade.addColorStop(1, "#000");
        layerCtx.fillStyle = fade;
        layerCtx.fillRect(0, 0, stageWidth, stageHeight);
      }
      layerCtx.globalCompositeOperation = "source-over";
    }
    ctx.drawImage(layer, 0, 0, stageWidth, stageHeight);
  }

  return function paintLoom(
    ctx: CanvasRenderingContext2D, box: JourneyBox, stageWidth: number, stageHeight: number, frame: ReturnType<typeof journeyFrame>,
  ) {
    if (!image.naturalWidth || frame.threads <= 0) return;
    const dx = box.width / (warpCount - 1);
    const dy = box.height / (weftCount - 1);
    const warpDepth = (column: number) => clampProgress((frame.warp - .64 - (column % 5) * .014) / .30);
    const weftDepth = (row: number) => clampProgress((frame.weave - row * .32 / (weftCount - 1)) / .68);
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = frame.threads;
    paintFeeds(ctx, box, stageWidth, stageHeight, frame);

    // From here one unit is one image pixel, with the image's corner at the corner of the weave.
    ctx.translate(box.x - margin * dx, box.y - margin * dy);
    ctx.scale(dx / cell, dy / cell);
    const { width, height } = weave;
    if (frame.weave >= 1) {
      ctx.drawImage(image, 0, 0, width, height, 0, 0, width, height);
      ctx.restore();
      return;
    }

    const rowTop = (row: number) => row === 0 ? 0 : (row + margin - .5) * cell;
    const rowEnd = (row: number) => row === weftCount - 1 ? height : rowTop(row + 1);
    const reached = Array.from({ length: weftCount }, (_, row) => width * weftDepth(row));

    // Taut warp, wherever no weft has passed yet.
    ctx.save();
    ctx.beginPath();
    reached.forEach((edge, row) => ctx.rect(edge, rowTop(row), width - edge, rowEnd(row) - rowTop(row)));
    ctx.clip();
    for (let column = 0; column < warpCount; column++) {
      const length = height * warpDepth(column);
      if (length > 0) ctx.drawImage(image, warpSprite(column), height - length, cell, length, (column + margin - .5) * cell, 0, cell, length);
    }
    ctx.restore();

    if (frame.weave > 0) {
      ctx.save();
      ctx.beginPath();
      reached.forEach((edge, row) => ctx.rect(0, rowTop(row), edge, rowEnd(row) - rowTop(row)));
      ctx.clip();
      ctx.drawImage(image, 0, 0, width, height, 0, 0, width, height);
      ctx.restore();

      // The leading end of each weft, still lying on top of the warp and casting a shadow on it.
      reached.forEach((edge, row) => {
        if (edge <= 0 || edge >= width) return;
        const length = Math.min(cell * 1.6, width - edge);
        const y = (row + margin - .5) * cell;
        ctx.fillStyle = "#050f2466";
        ctx.beginPath();
        ctx.roundRect(edge - 2, y + cell * .3, length, cell * .74, [0, cell * .3, cell * .3, 0]);
        ctx.fill();
        ctx.drawImage(image, width - length, weftSprite(row), length, cell, edge - 1, y, length, cell);
      });
    }
    ctx.restore();
  };
}
