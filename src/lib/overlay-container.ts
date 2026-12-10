/**
 * Where pop-ups, menus and tooltips attach: the element on full screen when
 * there is one (the dashboard's full-screen view), else the page. Only what is
 * inside the full-screen element is drawn, so an overlay attached to the body
 * would open unseen. `undefined` lets Radix use the body.
 */
export function overlayContainer(): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  return (document.fullscreenElement as HTMLElement | null) ?? undefined;
}
