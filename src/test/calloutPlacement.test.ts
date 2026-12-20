import { describe, expect, it } from 'vitest';
import { findCalloutPlacement, type CalloutRect } from '../utils/calloutPlacement';

const tabletHud: CalloutRect[] = [
  { left: 12, right: 807, top: 13, bottom: 137 },
  { left: 12, right: 332, top: 154, bottom: 456 },
  { left: 487, right: 807, top: 154, bottom: 370 },
  { left: 12, right: 807, top: 690, bottom: 932 },
];

describe('findCalloutPlacement', () => {
  it('moves a pin label clear of overlapping tablet HUD cards', () => {
    const placement = findCalloutPlacement({
      anchorX: 409.5,
      anchorY: 315.8,
      width: 178,
      height: 41,
      viewportWidth: 819,
      viewportHeight: 944,
      obstacles: tabletHud,
    });

    expect(placement).toEqual({
      left: 461.5,
      top: 378,
      side: 'right',
      vertical: 'below',
    });
    expect(
      tabletHud.some(
        (obstacle) =>
          placement!.left < obstacle.right &&
          placement!.left + 178 > obstacle.left &&
          placement!.top < obstacle.bottom &&
          placement!.top + 41 > obstacle.top,
      ),
    ).toBe(false);
  });

  it('keeps the normal above-right placement when clear', () => {
    expect(
      findCalloutPlacement({
        anchorX: 400,
        anchorY: 500,
        width: 150,
        height: 40,
        viewportWidth: 1200,
        viewportHeight: 900,
        obstacles: [],
      }),
    ).toEqual({ left: 452, top: 461, side: 'right', vertical: 'above' });
  });

  it('hides the callout when no collision-free position fits', () => {
    expect(
      findCalloutPlacement({
        anchorX: 40,
        anchorY: 40,
        width: 240,
        height: 100,
        viewportWidth: 300,
        viewportHeight: 200,
        obstacles: [{ left: 0, right: 300, top: 0, bottom: 200 }],
      }),
    ).toBeNull();
  });
});
