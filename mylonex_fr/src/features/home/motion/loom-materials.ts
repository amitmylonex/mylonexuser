export const conePositions = [90, 190, 290, 390, 490, 590];

/*
 * The six cones are one pre-rendered 3D image (public/images/landing/yarn-cones.webp) covering
 * x 0-680, y 510-680 of this drawing. The numbers below describe that render's camera and shape,
 * so the live yarn can sit on the same surface. Change them only together with the image.
 */
const view = { distance: 1700, sin: .2329, cos: .9725, floor: 640 };
const cone = { height: 88, base: 41.8, top: 29.6 };

/** A point on the wound surface: `height` above the floor, `angle` 0 facing the viewer. */
function onCone(index: number, angle: number, height: number) {
  const radius = cone.base + (cone.top - cone.base) * height / cone.height;
  const depth = Math.cos(angle) * radius;
  const scale = view.distance / (view.distance - height * view.sin - depth * view.cos);
  return {
    x: 340 + (conePositions[index] - 340 + Math.sin(angle) * radius) * scale,
    y: view.floor - (height * view.cos - depth * view.sin) * scale,
  };
}

/** Where the yarn lifts off. A creel cone stands still; the yarn circles its top edge. */
export function yarnTakeoff(index: number, winding: number) {
  const angle = winding * .36 + index * 1.6;
  const drop = 5 + 9 * (.5 + .5 * Math.sin(winding * .21 + index * 2.1));
  const lying: { x: number; y: number }[] = [];
  for (let step = 12; step >= 0; step--) {
    const along = step / 12;
    const turn = angle - along * .95;
    if (Math.cos(turn) > .04) lying.push(onCone(index, turn, cone.height - along * drop));
  }
  return { ...onCone(index, angle, cone.height), lying, behind: Math.cos(angle) < 0 };
}

export function paintCones(ctx: CanvasRenderingContext2D, image: HTMLImageElement) {
  ctx.drawImage(image, 0, 510, 680, 170);
}

/** Redraws a cone's cardboard tube, to cover yarn that passes behind it. */
export function paintTube(ctx: CanvasRenderingContext2D, image: HTMLImageElement, index: number) {
  const x = 340 + (conePositions[index] - 340) * 1.013;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, 541.4, 9, 2.1, 0, Math.PI, 2 * Math.PI);
  ctx.lineTo(x + 10, 553);
  ctx.ellipse(x, 553, 10, 2.4, 0, 0, Math.PI);
  ctx.closePath();
  ctx.clip();
  paintCones(ctx, image);
  ctx.restore();
}

export function metal(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, upright = false,
) {
  const light = ctx.createLinearGradient(x, y, upright ? x + w : x, upright ? y : y + h);
  light.addColorStop(0, "#8c98aa");
  light.addColorStop(.23, "#f4f7fc");
  light.addColorStop(.53, "#bec8d7");
  light.addColorStop(1, "#657187");
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(w, h) / 3);
  ctx.fill();
}

export function clothSurface(texture: HTMLImageElement, logo: HTMLImageElement) {
  const surface = document.createElement("canvas");
  surface.width = 960;
  surface.height = 650;
  const ctx = surface.getContext("2d");
  if (!ctx) return surface;
  const { width, height } = surface;
  ctx.fillStyle = "#edeff3";
  ctx.fillRect(0, 0, width, height);
  if (texture.naturalWidth) {
    const crop = texture.naturalHeight * width / height;
    ctx.drawImage(texture, (texture.naturalWidth - crop) / 2, 0, crop, texture.naturalHeight, 0, 0, width, height);
  }
  if (logo.naturalWidth) {
    const h = 472;
    const w = h * logo.naturalWidth / logo.naturalHeight;
    ctx.drawImage(logo, (width - w) / 2, (height - h) / 2, w, h);
  }
  // Alternate the upper yarn at every crossing, including across the logo.
  const tile = document.createElement("canvas");
  tile.width = tile.height = 8;
  const yarn = tile.getContext("2d");
  if (yarn) {
    yarn.fillStyle = "#22334a25";
    yarn.fillRect(0, 3, 4, 1);
    yarn.fillRect(4, 7, 4, 1);
    yarn.fillRect(7, 0, 1, 4);
    yarn.fillRect(3, 4, 1, 4);
    yarn.fillStyle = "#ffffff50";
    yarn.fillRect(0, 1, 4, 1);
    yarn.fillRect(4, 5, 4, 1);
    yarn.fillRect(5, 0, 1, 4);
    yarn.fillRect(1, 4, 1, 4);
    const pattern = ctx.createPattern(tile, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    }
  }
  ctx.fillStyle = "#667dab88";
  ctx.fillRect(0, 0, 3, height);
  ctx.fillRect(width - 3, 0, 3, height);
  return surface;
}
