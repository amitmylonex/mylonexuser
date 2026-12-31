type Box = { x: number; y: number; width: number; height: number };

/** Uneven, travelling folds: near 1 on a lit ridge, near -1 in a shaded valley. */
function fold(across: number, time: number) {
  return Math.sin(across * 15 + Math.sin(across * 5.3 + 1.2) * 1.5 - time * .8);
}

/** Shades the current path as rounded folds, using one continuous gradient so no slice edges show. */
function shadeFolds(ctx: CanvasRenderingContext2D, from: number, to: number, strength: number, ridge: (across: number) => number) {
  if (to - from < 1 || strength < .004) return;
  const stops = 64;
  const shade = ctx.createLinearGradient(from, 0, to, 0);
  const light = ctx.createLinearGradient(from, 0, to, 0);
  for (let i = 0; i <= stops; i++) {
    const value = ridge(i / stops);
    shade.addColorStop(i / stops, `rgba(18,30,72,${(Math.max(0, -value) ** 1.3 * strength).toFixed(3)})`);
    light.addColorStop(i / stops, `rgba(255,255,255,${(Math.max(0, value) ** 1.6 * strength * .8).toFixed(3)})`);
  }
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.fillStyle = light;
  ctx.fill();
}

/** The part woven so far: held taut by the loom, breathing slightly and pressed down by the shuttle. */
export function paintWovenCloth(
  ctx: CanvasRenderingContext2D, cloth: HTMLCanvasElement, box: Box, woven: number, shuttleX: number, press: number, time: number,
) {
  if (woven <= 0) return;
  const loose = Math.min(1, woven / 90);
  const bottom = (across: number) => {
    const dip = Math.exp(-(((box.x + across * box.width - shuttleX) / 34) ** 2)) * press;
    return box.y + woven + dip * 2.6 + fold(across, time) * .55 * loose;
  };
  const steps = 58;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(box.x, box.y);
  ctx.lineTo(box.x + box.width, box.y);
  for (let i = steps; i >= 0; i--) ctx.lineTo(box.x + box.width * i / steps, bottom(i / steps));
  ctx.closePath();
  ctx.save();
  ctx.clip();
  ctx.drawImage(cloth, 0, 0, cloth.width, cloth.height * Math.min(1, (woven + 3.5) / box.height), box.x, box.y, box.width, Math.min(box.height, woven + 3.5));
  // The newest rows sit in the shade of the reed.
  const edge = ctx.createLinearGradient(0, box.y + woven - 9, 0, box.y + woven);
  edge.addColorStop(0, "#1a2b4e00");
  edge.addColorStop(1, "#1a2b4e2e");
  ctx.fillStyle = edge;
  ctx.fillRect(box.x, box.y + woven - 9, box.width, 13);
  ctx.restore();
  shadeFolds(ctx, box.x, box.x + box.width, .1 * loose, across => fold(across, time));
  ctx.restore();
}

/** The finished cloth, free of the loom and rippling gently as it comes towards the viewer. */
export function paintLooseCloth(ctx: CanvasRenderingContext2D, cloth: HTMLCanvasElement, box: Box, wave: number, time: number) {
  const ridge = (across: number) => fold(across, time) * wave * 5;
  const x = (across: number) => box.x + box.width * across;
  const steps = 160;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) ctx.lineTo(x(i / steps), box.y + ridge(i / steps));
  for (let i = steps; i >= 0; i--) ctx.lineTo(x(i / steps), box.y + box.height + ridge(i / steps));
  ctx.closePath();
  ctx.save();
  ctx.clip();
  const slices = Math.max(48, Math.min(260, Math.round(box.width / 6)));
  for (let i = 0; i < slices; i++) {
    ctx.drawImage(cloth, i * cloth.width / slices, 0, cloth.width / slices, cloth.height,
      x(i / slices) - .4, box.y + ridge((i + .5) / slices) - 1, box.width / slices + .8, box.height + 3);
  }
  ctx.restore();
  shadeFolds(ctx, box.x, box.x + box.width, .11 * wave, across => fold(across, time));
  ctx.restore();
}
