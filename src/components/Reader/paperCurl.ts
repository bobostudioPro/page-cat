type Theme = 'paper' | 'sepia' | 'night';
type Point = { x: number; y: number };

const radiusRatio = .12;

// Solve for the fold position whose lifted corner reaches the pointer.
// The semicircle consumes πr of paper while projecting across only 2r.
export function dragProgress(dx: number, dy: number, width: number, height: number) {
  if (dx <= 0) return 0;
  const travel = Math.hypot(dx, Math.max(0, dy));
  const maxRadius = Math.min(width, height) * radiusRatio;
  let p = 0;
  for (let i = 0; i < 5; i++) {
    const radius = maxRadius * Math.sin(Math.PI * p);
    p = Math.min(.995, (travel + (Math.PI - 2) * radius) / (2 * width));
  }
  return p;
}

const paper = {
  paper: ['#f3ecdc', '#fffdf7', '#f7f3e9', '#d1c5ad', '#a59883'],
  sepia: ['#e2c69c', '#fbe8c1', '#efd8ae', '#bea178', '#8b7152'],
  night: ['#241e19', '#443b31', '#332b23', '#201b17', '#0c0a08'],
};

// Retain the actual PDF raster, including the visible highlights, for just one turn.
export function captureSheet(page: HTMLElement, theme: Theme) {
  const pdf = page.querySelector<HTMLCanvasElement>('.pdf-canvas');
  if (!pdf || page.dataset.status !== 'ready') return null;
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, 2048 / Math.max(pdf.width, pdf.height));
  canvas.width = Math.max(1, Math.round(pdf.width * ratio));
  canvas.height = Math.max(1, Math.round(pdf.height * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.filter = getComputedStyle(pdf).filter;
  ctx.drawImage(pdf, 0, 0, canvas.width, canvas.height);
  ctx.filter = 'none';
  const box = page.getBoundingClientRect();
  ctx.scale(canvas.width / box.width, canvas.height / box.height);
  for (const mark of page.querySelectorAll<HTMLElement>('.hl, .note-dot')) {
    const rect = mark.getBoundingClientRect();
    const style = getComputedStyle(mark);
    const underline = mark.classList.contains('hl-underline');
    ctx.fillStyle = underline ? style.borderBottomColor : style.backgroundColor;
    ctx.globalAlpha = Number(style.opacity);
    ctx.globalCompositeOperation = theme === 'night' ? 'source-over' : 'multiply';
    const height = underline ? 2 : rect.height;
    ctx.fillRect(rect.left - box.left, rect.bottom - box.top - height, rect.width, height);
  }
  return canvas;
}

// Work in coordinates perpendicular and parallel to the fold. Arc length stays
// constant as the sheet wraps around a cylinder and travels down its far side.
export function drawCurl(
  ctx: CanvasRenderingContext2D, face: HTMLCanvasElement, theme: Theme,
  progress: number, backward: boolean, fromTop: boolean, tilt: number,
) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (progress >= 1) return;
  if (progress <= 0) {
    ctx.drawImage(face, 0, 0, w, h);
    return;
  }

  const cx = backward ? 0 : w;
  const cy = fromTop ? 0 : h;
  const angle = tilt * (1 - progress) ** 1.65;
  const nx = Math.cos(angle) * (backward ? -1 : 1);
  const ny = Math.sin(angle) * (fromTop ? -1 : 1);
  const span = Math.hypot(w, h);
  const radius = Math.max(.01, Math.min(w, h) * radiusRatio * Math.sin(progress * Math.PI));
  const distance = w * progress + radius;
  const halfArc = Math.PI * radius / 2;
  const corners = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => ({
    x: (x - cx) * nx + (y - cy) * ny + distance,
    y: (y - cy) * nx - (x - cx) * ny,
  }));

  ctx.save();
  ctx.transform(nx, ny, -ny, nx, cx - distance * nx, cy - distance * ny);

  // The page underneath receives a soft moving shadow beyond the raised ridge.
  const lift = Math.min(1, (1 - progress) * 7, progress * 12);
  const shadow = ctx.createLinearGradient(radius, 0, radius * 3.1, 0);
  shadow.addColorStop(0, `rgba(36,21,8,${.35 * lift})`);
  shadow.addColorStop(.4, `rgba(43,24,8,${.14 * lift})`);
  shadow.addColorStop(1, 'rgba(36,21,8,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(radius - 1, -span, radius * 2.1 + 1, 2 * span);

  function texture(offset: number, scale: number) {
    ctx.save();
    ctx.translate(offset, 0);
    ctx.scale(scale, 1);
    ctx.transform(nx, -ny, ny, nx, distance - cx * nx - cy * ny, cx * ny - cy * nx);
    ctx.drawImage(face, 0, 0, w, h);
    ctx.restore();
  }

  // The flat portion needs only one draw. Narrow strips compress progressively
  // as the front surface turns away from the reader.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-span, -span, span + .6, span * 2);
  ctx.clip();
  texture(0, 1);
  ctx.restore();
  const bands = Math.max(4, Math.min(24, Math.ceil(radius / 4)));
  for (let i = 0; i < bands; i++) {
    const s = halfArc * i / bands;
    const a = radius * Math.sin(s / radius);
    const b = radius * Math.sin((s + halfArc / bands) / radius);
    const scale = (b - a) * bands / halfArc;
    ctx.save();
    ctx.beginPath();
    ctx.rect(a - .55, -span, b - a + 1.1, 2 * span);
    ctx.clip();
    texture(a - scale * s, scale);
    ctx.restore();
  }

  // Clip the original rectangle at the crest. Sample just the curved part of
  // each edge, then reflect the remaining straight edges of the paper back.
  const back = new Path2D();
  function project({ x, y }: Point) {
    back.lineTo(x >= 2 * halfArc ? 2 * halfArc - x : radius * Math.sin(x / radius), y);
  }
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    if (a.x >= halfArc) project(a);
    if (a.x === b.x) continue;
    for (let step = 0; step <= bands; step++) {
      const s = halfArc * (1 + (b.x > a.x ? step : bands - step) / bands);
      const t = (s - a.x) / (b.x - a.x);
      if (t > 0 && t < 1) project({ x: s, y: a.y + (b.y - a.y) * t });
    }
  }
  const colors = paper[theme];
  back.closePath();
  const underside = ctx.createLinearGradient(-Math.max(w * .16, radius), 0, radius, 0);
  [0, .34, .59, .91, 1].forEach((stop, i) => underside.addColorStop(stop, colors[i]));
  ctx.fillStyle = underside;
  ctx.shadowColor = `rgba(28,15,4,${.4 * lift})`;
  ctx.shadowBlur = Math.min(36, .4 * radius);
  ctx.shadowOffsetY = radius * .14;
  ctx.fill(back);
  ctx.shadowColor = 'transparent';
  ctx.save();
  ctx.clip(back);
  ctx.globalAlpha = theme === 'night' ? .065 : .105;
  texture(2 * halfArc, -1);
  ctx.restore();
  ctx.strokeStyle = theme === 'night' ? '#a48d7055' : '#fffbedab';
  ctx.lineWidth = Math.max(.8, w / 900);
  ctx.stroke(back);
  ctx.restore();
}
