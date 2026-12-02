"use client";

import * as React from "react";
import { usePrefersReducedMotion } from "@/features/dashboard/charts/chart-utils";

/**
 * A number that eases to `target`: from 0 when first drawn, from where it was
 * when the target moves, and from 0 again whenever `replay` changes. With
 * reduced motion asked for, it is simply the target.
 */
export function useRise(target: number, { duration = 900, replay }: { duration?: number; replay?: unknown } = {}): number {
  const reduce = usePrefersReducedMotion();
  const [value, setValue] = React.useState(0);
  const current = React.useRef(0);
  const lastReplay = React.useRef(replay);
  React.useEffect(() => {
    if (reduce) return;
    if (lastReplay.current !== replay) {
      lastReplay.current = replay;
      current.current = 0;
    }
    const origin = current.current;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - t) ** 3;
      current.current = origin + (target - origin) * eased;
      setValue(current.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reduce, duration, replay]);
  return reduce ? target : value;
}
