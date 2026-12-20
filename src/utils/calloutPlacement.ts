export interface CalloutRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface CalloutPlacement {
  left: number;
  top: number;
  side: 'left' | 'right';
  vertical: 'above' | 'below';
}

interface CalloutPlacementInput {
  anchorX: number;
  anchorY: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  obstacles: CalloutRect[];
}

const intersects = (a: CalloutRect, b: CalloutRect): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export function findCalloutPlacement({
  anchorX,
  anchorY,
  width,
  height,
  viewportWidth,
  viewportHeight,
  obstacles,
}: CalloutPlacementInput): CalloutPlacement | null {
  const options = [
    { side: 'right' as const, vertical: 'above' as const, xOffset: 52, yOffset: -height + 1 },
    { side: 'right' as const, vertical: 'below' as const, xOffset: 52, yOffset: 14 },
    { side: 'left' as const, vertical: 'above' as const, xOffset: -width - 52, yOffset: -height + 1 },
    { side: 'left' as const, vertical: 'below' as const, xOffset: -width - 52, yOffset: 14 },
  ];

  const candidates = options.flatMap((option) => {
    const rect = {
      left: anchorX + option.xOffset,
      right: anchorX + option.xOffset + width,
      top: anchorY + option.yOffset,
      bottom: anchorY + option.yOffset + height,
    };
    const collisions = obstacles.filter((obstacle) => intersects(rect, obstacle));
    if (collisions.length === 0) return [option];

    const below = Math.max(...collisions.map((obstacle) => obstacle.bottom)) + 8 - anchorY;
    const above = Math.min(...collisions.map((obstacle) => obstacle.top)) - height - 8 - anchorY;
    return [option, { ...option, vertical: 'below' as const, yOffset: below }, { ...option, vertical: 'above' as const, yOffset: above }];
  });

  for (const candidate of candidates) {
    const left = anchorX + candidate.xOffset;
    const top = anchorY + candidate.yOffset;
    const rect = { left, right: left + width, top, bottom: top + height };
    const inViewport =
      left >= 8 && rect.right <= viewportWidth - 8 && top >= 8 && rect.bottom <= viewportHeight - 8;
    if (inViewport && obstacles.every((obstacle) => !intersects(rect, obstacle))) {
      return { left, top, side: candidate.side, vertical: candidate.vertical };
    }
  }

  return null;
}
