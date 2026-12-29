import { captureSheet } from './paperCurl';

type Theme = 'paper' | 'sepia' | 'night';
type Pt = { x: number; y: number };

// Orient a captured PDF page so its spine-side edge is at local x = 0 and its
// outer edge is at local x = width. Canvas transforms then mirror geometry for
// the left leaf while text on both faces reads in the right direction.
export function captureLeaf(page: HTMLElement, spineOnRight: boolean, theme: Theme) {
  const base = captureSheet(page, theme);
  if (!base || !spineOnRight) return base;
  const flipped = document.createElement('canvas');
  flipped.width = base.width;
  flipped.height = base.height;
  const ctx = flipped.getContext('2d');
  if (!ctx) return null;
  ctx.translate(base.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(base, 0, 0);
  return flipped;
}

// Tangent angle along the leaf measured from the table: theta is the rigid
// rotation of the spine hinge (0 = lying right, π = lying left), and curl is a
// smooth arch that vanishes at both spine and tip and relaxes to 0 on landing.
function profileAngle(theta: number, curl: number, t: number) {
  return theta + curl * Math.sin(Math.PI * t);
}

function integrateCurve(theta: number, curl: number, w: number, steps: number) {
  const xs: number[] = [0];
  const zs: number[] = [0];
  let x = 0;
  let z = 0;
  for (let i = 1; i <= steps; i++) {
    const t0 = (i - 1) / steps;
    const t1 = i / steps;
    const a0 = profileAngle(theta, curl, t0);
    const a1 = profileAngle(theta, curl, t1);
    const am = profileAngle(theta, curl, (t0 + t1) / 2);
    x += ((Math.cos(a0) + 4 * Math.cos(am) + Math.cos(a1)) / 6) * (w / steps);
    z += ((Math.sin(a0) + 4 * Math.sin(am) + Math.sin(a1)) / 6) * (w / steps);
    xs.push(x);
    zs.push(z);
  }
  return { xs, zs };
}

// Horizontal projection of the sheet's free edge, measured from the spine.
// Sweeps from +w (flat on the right) down to -w (flat on the left).
export function tipProjectionX(p: number, w: number) {
  const liftEnv = Math.sin(Math.PI * Math.max(0, Math.min(1, p)));
  return integrateCurve(Math.PI * p, -0.48 * liftEnv, w, 32).xs[32];
}

export type BookCurlOptions = {
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
  theme: Theme;
  progress: number;
  forward: boolean;
  skew: number;
  spineX: number;
  pageW: number;
  pageH: number;
};

// A leaf bends from a fixed spine hinge: arc length along the paper is kept,
// height above the desk is foreshortened by an oblique camera (38% of z).
export function drawBookCurl(ctx: CanvasRenderingContext2D, o: BookCurlOptions) {
  const k = ctx.canvas.width / Math.max(1, o.pageW * 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (o.progress >= 1) return;
  ctx.setTransform(k, 0, 0, k, 0, 0);

  const side = o.forward ? 1 : -1;
  const spineX = o.spineX;
  const { pageW: w, pageH: h } = o;
  const p = Math.max(0, Math.min(1, o.progress));

  if (p <= 0.0005) {
    ctx.save();
    ctx.translate(spineX, 0);
    ctx.scale(side, 1);
    ctx.drawImage(o.front, 0, 0, w, h);
    ctx.restore();
    return;
  }

  const theta = Math.PI * p;
  const liftEnv = Math.sin(Math.PI * p);
  const curl = -0.48 * liftEnv;
  const skewAngle = o.skew * 0.2 * Math.pow(liftEnv, 0.85);
  const zTilt = 0.38;

  const top = integrateCurve(theta + skewAngle, curl, w, 56);
  const bot = integrateCurve(theta - skewAngle, curl, w, 56);
  const n = top.xs.length - 1;

  const topPts: Pt[] = top.xs.map((x, i) => ({ x, y: -top.zs[i] * zTilt }));
  const botPts: Pt[] = bot.xs.map((x, i) => ({ x, y: h - bot.zs[i] * zTilt }));

  ctx.save();
  ctx.translate(spineX, 0);
  ctx.scale(side, 1);

  // Contact + cast shadow of the curved sheet onto the pages underneath.
  const silhouette = new Path2D();
  topPts.forEach((pt, i) => (i ? silhouette.lineTo(pt.x, pt.y) : silhouette.moveTo(pt.x, pt.y)));
  for (let i = n; i >= 0; i--) silhouette.lineTo(botPts[i].x, botPts[i].y);
  silhouette.closePath();

  const liftFactor = Math.min(1, Math.sin(Math.PI * p) * 1.4 + 0.15);
  ctx.save();
  ctx.fillStyle = o.theme === 'night' ? '#26201a' : o.theme === 'sepia' ? '#f1d8ac' : '#f5efe2';
  ctx.shadowColor = `rgba(20,10,3,${0.36 + 0.18 * liftFactor})`;
  ctx.shadowBlur = (22 + 30 * liftFactor) * k;
  ctx.shadowOffsetX = side * (8 + 20 * liftFactor) * k;
  ctx.shadowOffsetY = (10 + 20 * liftFactor) * k;
  ctx.fill(silhouette);
  ctx.restore();

  const fw = o.front.width;
  const fh = o.front.height;
  const bw = o.back.width;
  const bh = o.back.height;
  const overlap = 0.75; // px in local space, hides antialiased strip seams

  // Map a slice [u0, u1] of a texture onto a narrow quad of the curved sheet.
  const strip = (
    tex: HTMLCanvasElement, sw: number, sh: number,
    i: number, u0: number, u1: number,
  ) => {
    const a = topPts[i];
    const b = topPts[i + 1];
    const d = botPts[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const ex = (dx / len) * overlap;
    const ey = (dy / len) * overlap;
    const padFrac = overlap / len;
    const span = u1 - u0;
    const sx0 = Math.max(0, u0 - span * padFrac);
    const sx1 = Math.min(1, u1 + span * padFrac);
    ctx.save();
    ctx.transform(
      ((b.x - a.x) / len) * (len + 2 * overlap),
      ((b.y - a.y) / len) * (len + 2 * overlap),
      d.x - a.x,
      d.y - a.y,
      a.x - ex,
      a.y - ey,
    );
    ctx.drawImage(tex, sx0 * sw, 0, (sx1 - sx0) * sw, sh, 0, 0, 1, 1);
    ctx.restore();
  };

  type Shade = { quad: [Pt, Pt, Pt, Pt]; phi: number; t: number; isBack: boolean };
  const shades: Shade[] = [];

  // Two passes keep the front/back boundary clean without re-sampling.
  for (let pass = 0; pass < 2; pass++) {
    const wantBack = pass === 1;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const phi = profileAngle(theta, curl, t);
      const isBack = phi >= Math.PI / 2;
      if (isBack !== wantBack) continue;
      if (!isBack) strip(o.front, fw, fh, i, i / n, (i + 1) / n);
      else strip(o.back, bw, bh, i, i / n, (i + 1) / n);
      shades.push({ quad: [topPts[i], topPts[i + 1], botPts[i + 1], botPts[i]], phi, t, isBack });
    }
  }

  // Curvature lighting: warm highlight on the crest, deeper tone in the fold,
  // plus gutter shading where paper bends out of the spine.
  for (const { quad, phi, t } of shades) {
    const [a, b, c, d] = quad;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    const facing = Math.cos(phi - 0.85);
    const crest = Math.max(0, facing) * Math.sin(phi) * 0.16;
    const shade = (1 - Math.cos(phi - 0.4)) * 0.085 + Math.max(0, -facing) * 0.14;
    const gutter = Math.max(0, 1 - t / 0.16) * 0.2;
    if (crest > 0.004) {
      ctx.fillStyle = `rgba(255,250,236,${crest})`;
      ctx.fill();
    }
    const dark = shade + gutter;
    if (dark > 0.004) {
      ctx.fillStyle = `rgba(38,22,9,${Math.min(0.36, dark)})`;
      ctx.fill();
    }
  }

  // Crisp paper edge along the free edge of the turning leaf.
  ctx.beginPath();
  ctx.moveTo(topPts[n].x, topPts[n].y);
  ctx.lineTo(botPts[n].x, botPts[n].y);
  ctx.strokeStyle = o.theme === 'night' ? 'rgba(190,168,134,0.45)' : 'rgba(255,251,238,0.78)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.restore();
}
