import { describe, expect, it } from 'vitest';
import type { DataPoint } from '../../shared/types';
import {
  areaPath,
  BUBBLE_RADIUS,
  bubbleRadius,
  buildScales,
  formatChange,
  formatValue,
  linePath,
  nearestBubble,
  nearestByX,
} from '../utils/chartMath';

const pts = (ys: number[], x0 = 0): DataPoint[] => ys.map((y, i) => ({ x: x0 + i, y }));

describe('buildScales', () => {
  const points = pts([10, 12, 11, 15, 14], 1990);

  it('returns null until the container has a real size (ResizeObserver reports 0 on first mount)', () => {
    expect(buildScales({ width: 0, height: 0, points, kind: 'line' })).toBeNull();
    expect(buildScales({ width: 59, height: 400, points, kind: 'line' })).toBeNull();
    expect(buildScales({ width: 400, height: 59, points, kind: 'line' })).toBeNull();
    expect(buildScales({ width: 400, height: 300, points: [], kind: 'line' })).toBeNull();
  });

  it('maps data to pixels inside the plot and back without drift', () => {
    const scales = buildScales({ width: 800, height: 400, points, kind: 'line' });
    expect(scales).not.toBeNull();
    if (!scales) return;
    expect(scales.x(1990)).toBeCloseTo(scales.plot.x, 6);
    expect(scales.x(1994)).toBeCloseTo(scales.plot.x + scales.plot.w, 6);
    expect(scales.x.invert(scales.x(1992.5))).toBeCloseTo(1992.5, 6);
    for (const value of [10, 12, 13.7, 15]) {
      expect(scales.yLeft.invert(scales.yLeft(value))).toBeCloseTo(value, 6);
      expect(scales.yLeft(value)).toBeGreaterThanOrEqual(scales.plot.y);
      expect(scales.yLeft(value)).toBeLessThanOrEqual(scales.plot.y + scales.plot.h);
    }
    expect(scales.yRight).toBeNull();
    expect(scales.r).toBeNull();
  });

  it('adds a right axis only when an overlay series is supplied, and narrows the plot for it', () => {
    const plain = buildScales({ width: 800, height: 400, points, kind: 'line' });
    const withOverlay = buildScales({
      width: 800,
      height: 400,
      points,
      kind: 'line',
      overlayPoints: pts([1, 2, 3, 2, 1], 1990),
    });
    expect(plain?.yRight).toBeNull();
    expect(withOverlay?.yRight).not.toBeNull();
    expect(withOverlay!.plot.w).toBeLessThan(plain!.plot.w);
    expect(buildScales({ width: 800, height: 400, points, kind: 'line', overlayPoints: [] })?.yRight).toBeNull();
  });

  it('never pads a count-like series below zero, but keeps breathing room for series far from zero', () => {
    const sunspots = pts([2, 60, 150, 220, 270, 180, 80, 12], 1980);
    const co2 = pts([315.98, 320, 331, 354, 390, 420, 427], 1959);
    const left = buildScales({ width: 800, height: 400, points: sunspots, kind: 'line' })!.yLeft.domain();
    const ppm = buildScales({ width: 800, height: 400, points: co2, kind: 'line' })!.yLeft.domain();
    expect(left[0]).toBe(0);
    expect(left[1]).toBeGreaterThanOrEqual(270);
    expect(ppm[0]).toBeLessThan(315.98); // not floored at zero: the curve keeps its shape
    expect(ppm[1]).toBeGreaterThan(427);
  });

  it('starts the bubble axis at zero, so a lower bubble is a closer pass', () => {
    const bubbles: DataPoint[] = [
      { x: 2000.2, y: 0.5, size: 20 },
      { x: 2001.5, y: 3.2, size: 400 },
    ];
    const scales = buildScales({ width: 800, height: 400, points: bubbles, kind: 'bubble' });
    expect(scales).not.toBeNull();
    if (!scales) return;
    expect(scales.yLeft.domain()[0]).toBe(0);
    expect(scales.yLeft.domain()[1]).toBeGreaterThanOrEqual(3.2);
    expect(scales.yLeft(0.5)).toBeGreaterThan(scales.yLeft(3.2)); // closer to the bottom
    expect(scales.r).not.toBeNull();
  });

  it('clamps bubble radii to [4, 22] px and gives unknown sizes the minimum', () => {
    const bubbles: DataPoint[] = [
      { x: 2000, y: 1, size: 1 },
      { x: 2001, y: 1, size: 50_000 },
      { x: 2002, y: 1, size: 200 },
      { x: 2003, y: 1, size: null },
    ];
    const scales = buildScales({ width: 800, height: 400, points: bubbles, kind: 'bubble' });
    expect(scales).not.toBeNull();
    if (!scales) return;
    expect(bubbleRadius(scales, 1)).toBe(BUBBLE_RADIUS[0]);
    expect(bubbleRadius(scales, 50_000)).toBe(BUBBLE_RADIUS[1]);
    expect(bubbleRadius(scales, null)).toBe(BUBBLE_RADIUS[0]);
    expect(bubbleRadius(scales, undefined)).toBe(BUBBLE_RADIUS[0]);
    const mid = bubbleRadius(scales, 200);
    expect(mid).toBeGreaterThan(BUBBLE_RADIUS[0]);
    expect(mid).toBeLessThan(BUBBLE_RADIUS[1]);
    expect(scales.yRight).toBeNull();
  });
});

describe('path builders', () => {
  const points = pts([1, 2, 3], 2000);

  it('draws straight segments only', () => {
    const d = linePath(points, (x) => x * 2, (y) => y * 10);
    expect(d).toBe('M4000 10L4002 20L4004 30');
  });

  it('closes the area at the baseline and skips invalid points', () => {
    const mixed = [...points, { x: 2003, y: Number.NaN }];
    const area = areaPath(mixed, (x) => x, (y) => y, 99);
    expect(area.startsWith('M2000 1L2001 2L2002 3')).toBe(true);
    expect(area.endsWith('L2002 99L2000 99Z')).toBe(true);
    expect(linePath([{ x: 1, y: Number.NaN }], (v) => v, (v) => v)).toBe('');
    expect(areaPath([], (v) => v, (v) => v, 0)).toBe('');
  });
});

describe('nearest lookup', () => {
  const points = pts([0, 0, 0, 0, 0], 1990);

  it('finds the point whose x is closest (binary search)', () => {
    expect(nearestByX(points, 1992.4)?.x).toBe(1992);
    expect(nearestByX(points, 1992.6)?.x).toBe(1993);
    expect(nearestByX(points, 1000)?.x).toBe(1990);
    expect(nearestByX([], 1)).toBeNull();
  });

  it('finds the bubble under the pointer and nothing when far away', () => {
    const bubbles: DataPoint[] = [
      { x: 2000.25, y: 1, size: 30 },
      { x: 2001.75, y: 4, size: 30 },
    ];
    const scales = buildScales({ width: 800, height: 400, points: bubbles, kind: 'bubble' });
    expect(scales).not.toBeNull();
    if (!scales) return;
    const px = scales.x(2000.25);
    const py = scales.yLeft(1);
    expect(nearestBubble(bubbles, scales, px + 3, py + 3)?.x).toBeCloseTo(2000.25, 6);
    expect(nearestBubble(bubbles, scales, px, py - 80)).toBeNull();
    expect(nearestBubble(bubbles, scales, 5, 5)).toBeNull();
  });
});

describe('formatting', () => {
  it('formats values with their unit', () => {
    expect(formatValue(0.22, '°C anomaly')).toBe('+0.22 °C');
    expect(formatValue(-0.18, '°C anomaly')).toBe('−0.18 °C');
    expect(formatValue(0, '°C anomaly')).toBe('0.00 °C');
    expect(formatValue(27.16, '°C')).toBe('27.16 °C');
    expect(formatValue(421.08, 'ppm')).toBe('421.08 ppm');
    expect(formatValue(0.0886, 'LD')).toBe('0.089 LD');
    expect(formatValue(710.4, 'approaches')).toBe('710');
    expect(formatValue(123.2, 'sunspots')).toBe('123.2');
  });

  it('always shows the direction of a change', () => {
    expect(formatChange(0.19, '°C anomaly')).toBe('+0.19 °C');
    expect(formatChange(-0.5, '°C anomaly')).toBe('−0.50 °C');
    expect(formatChange(33, 'ppm')).toBe('+33.00 ppm');
  });
});
