import { useMemo } from 'react';
import type { DataPoint, SeriesKind } from '../../shared/types';
import { buildScales, type Scales } from '../utils/chartMath';
import type { ElementSize } from './useElementSize';

export interface ScaleArgs {
  size: ElementSize;
  points: DataPoint[];
  kind: SeriesKind;
  overlayPoints?: DataPoint[];
}

/** Memoized chart scales; null until the container has a real size and there are points. */
export function useScales({ size, points, kind, overlayPoints }: ScaleArgs): Scales | null {
  const { width, height } = size;
  return useMemo(
    () => buildScales({ width, height, points, kind, overlayPoints }),
    [width, height, points, kind, overlayPoints],
  );
}
