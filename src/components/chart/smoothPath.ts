import type { DataPoint } from '../../../shared/types';

const r1 = (v: number): number => Math.round(v * 10) / 10;

interface ScreenPt {
  x: number;
  y: number;
}

function toScreenPoints(
  points: DataPoint[],
  xScale: (v: number) => number,
  yScale: (v: number) => number,
): ScreenPt[] {
  const out: ScreenPt[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const sx = xScale(p.x);
    const sy = yScale(p.y);
    if (Number.isFinite(sx) && Number.isFinite(sy)) {
      out.push({ x: sx, y: sy });
    }
  }
  return out;
}

/**
 * Fritsch-Carlson monotone cubic Hermite SVG path.
 * Smooths jagged annual segments with ZERO vertical overshoot past real measured values.
 */
export function monotoneLinePath(
  points: DataPoint[],
  xScale: (v: number) => number,
  yScale: (v: number) => number,
): string {
  const pts = toScreenPoints(points, xScale, yScale);
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${r1(pts[0].x)} ${r1(pts[0].y)}`;
  if (n === 2) return `M${r1(pts[0].x)} ${r1(pts[0].y)}L${r1(pts[1].x)} ${r1(pts[1].y)}`;

  const h = new Float64Array(n - 1);
  const d = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    h[i] = dx;
    d[i] = Math.abs(dx) < 1e-6 ? 0 : (pts[i + 1].y - pts[i].y) / dx;
  }

  const m = new Float64Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0; // Local extremum -> flat tangent prevents any overshoot
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }

  // Fritsch-Carlson monotonicity clamp
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const alpha = m[i] / d[i];
      const beta = m[i + 1] / d[i];
      const sumSq = alpha * alpha + beta * beta;
      if (sumSq > 9) {
        const tau = 3 / Math.sqrt(sumSq);
        m[i] = tau * alpha * d[i];
        m[i + 1] = tau * beta * d[i];
      }
    }
  }

  let path = `M${r1(pts[0].x)} ${r1(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = h[i];
    if (Math.abs(dx) < 1e-6) {
      path += `L${r1(pts[i + 1].x)} ${r1(pts[i + 1].y)}`;
      continue;
    }
    const c1x = pts[i].x + dx / 3;
    const c1y = pts[i].y + (m[i] * dx) / 3;
    const c2x = pts[i + 1].x - dx / 3;
    const c2y = pts[i + 1].y - (m[i + 1] * dx) / 3;
    path += `C${r1(c1x)} ${r1(c1y)},${r1(c2x)} ${r1(c2y)},${r1(pts[i + 1].x)} ${r1(pts[i + 1].y)}`;
  }
  return path;
}

/** Monotone smooth area closed cleanly down to `baseY`. */
export function monotoneAreaPath(
  points: DataPoint[],
  xScale: (v: number) => number,
  yScale: (v: number) => number,
  baseY: number,
): string {
  const pts = toScreenPoints(points, xScale, yScale);
  if (pts.length < 2) return '';
  const curve = monotoneLinePath(points, xScale, yScale);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const base = r1(baseY);
  return `${curve}L${r1(last.x)} ${base}L${r1(first.x)} ${base}Z`;
}
