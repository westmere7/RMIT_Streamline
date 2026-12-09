"use client";

import * as React from "react";

/**
 * Where the browser's own right-click menu still makes sense: a field (paste,
 * spelling), a link (open in a new tab, copy the address), a picture or a
 * video (save, copy). Anything can opt in with `data-native-menu`.
 */
const NATIVE_MENU_TARGETS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], a[href], img, video, audio, [data-native-menu]';

/** Whether a right-click on `target` should get the browser's own menu. */
export function wantsNativeMenu(target: EventTarget | null, selection: Selection | null): boolean {
  // Text picked out to copy, or search for.
  if (selection && !selection.isCollapsed && selection.toString().trim() !== "") return true;
  const element = target instanceof Element ? target : null;
  return !!element?.closest(NATIVE_MENU_TARGETS);
}

/**
 * The browser's right-click menu is off across the app, which answers a
 * right-click with menus of its own; it stays where it is the useful one
 * (wantsNativeMenu). A right-click that opened one of the app's menus has
 * already been taken, and is left alone.
 */
export function NativeContextMenuGuard() {
  React.useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      if (wantsNativeMenu(event.target, window.getSelection())) return;
      event.preventDefault();
    };
    // Bubbling, last: the app's own menus see the event first.
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);
  return null;
}
