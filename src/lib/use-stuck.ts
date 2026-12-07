"use client";

import * as React from "react";

/**
 * Whether a sticky bar is pinned right now, rather than sitting where it is.
 *
 * A bar pinned inside a scroll area with padding stops short of its edge, and
 * what scrolls past shows through the gap. Once it is pinned, it can cover that
 * gap; at rest it must not, or it would hide what sits above or below it.
 *
 * Put `sentinel` on an empty element right before the bar (`edge` "top") or
 * right after it ("bottom"), and `bar` on the bar. At rest the two touch; once
 * the bar is pinned, the scroll carries the sentinel away from it.
 */
export function useStuck<T extends HTMLElement = HTMLElement>(edge: "top" | "bottom") {
  const sentinel = React.useRef<HTMLDivElement>(null);
  const bar = React.useRef<T>(null);
  const [stuck, setStuck] = React.useState(false);
  React.useEffect(() => {
    const check = () => {
      const s = sentinel.current?.getBoundingClientRect();
      const b = bar.current?.getBoundingClientRect();
      if (!s || !b) return;
      setStuck(edge === "top" ? s.bottom < b.top - 0.5 : s.top > b.bottom + 0.5);
    };
    check();
    // Any scroll on the page, whichever box it is in.
    window.addEventListener("scroll", check, true);
    window.addEventListener("resize", check);
    const parent = bar.current?.parentElement;
    const resized = typeof ResizeObserver === "undefined" || !parent ? null : new ResizeObserver(check);
    if (parent) resized?.observe(parent);
    return () => {
      window.removeEventListener("scroll", check, true);
      window.removeEventListener("resize", check);
      resized?.disconnect();
    };
  }, [edge]);
  return { sentinel, bar, stuck };
}
