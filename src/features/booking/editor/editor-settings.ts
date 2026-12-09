"use client";

import * as React from "react";

/**
 * How the form editor behaves for whoever is using it: kept in this browser,
 * like auto-save, and read by the editor wherever it is open.
 */
export interface EditorSettings {
  /** While a block is being typed in, the others fade back. */
  fadeOthers: boolean;
  /** How far they fade: a little (light) or a lot (strong). */
  fadeStrength: "light" | "strong";
  /** Deleting a block asks first. */
  confirmDelete: boolean;
  /** The question numbers on the blocks. */
  showNumbers: boolean;
  /** How large the form shows in the editor, in percent (EDITOR_ZOOM). */
  zoom: number;
}

/** The editor's zoom: 80% to 120%, in steps of 5. */
export const EDITOR_ZOOM = { min: 80, max: 120, step: 5 } as const;

/** A stored zoom held to the range and the steps; anything unreadable is 100%. */
export function editorZoom(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 100;
  const stepped = Math.round(n / EDITOR_ZOOM.step) * EDITOR_ZOOM.step;
  return Math.min(EDITOR_ZOOM.max, Math.max(EDITOR_ZOOM.min, stepped));
}

const KEY = "streamline.booking-editor-settings";
const DEFAULTS: EditorSettings = { fadeOthers: true, fadeStrength: "strong", confirmDelete: true, showNumbers: true, zoom: 100 };

/** Held here too, for a browser that refuses storage: kept for this visit only. */
let fallback: EditorSettings = DEFAULTS;
let cachedRaw: string | null | undefined;
let cached: EditorSettings = DEFAULTS;
const listeners = new Set<() => void>();

function read(): EditorSettings {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return fallback;
  }
  // The same object while nothing changed, as useSyncExternalStore needs.
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    cached = { ...DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<EditorSettings>) : {}) };
  } catch {
    cached = DEFAULTS;
  }
  return cached;
}

export function setEditorSetting<K extends keyof EditorSettings>(key: K, value: EditorSettings[K]) {
  const next = { ...read(), [key]: value };
  fallback = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the fallback above carries it.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Ctrl + scroll (or a trackpad pinch, which arrives as one) over `target` zooms
 * the editor a step at a time, and never the page: the browser's own zoom is
 * stopped only while the pointer is over the editor. A pinch sends many small
 * deltas, so they add up to a step before it moves.
 */
export function useEditorWheelZoom(target: HTMLElement | null) {
  React.useEffect(() => {
    if (!target) return;
    let pending = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // Lines and pages count as a full step; pixels add up to one.
      pending += event.deltaMode === 0 ? event.deltaY : Math.sign(event.deltaY) * 100;
      if (Math.abs(pending) < 40) return;
      const direction = pending < 0 ? 1 : -1;
      pending = 0;
      const current = editorZoom(read().zoom);
      const next = editorZoom(current + direction * EDITOR_ZOOM.step);
      if (next !== current) setEditorSetting("zoom", next);
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    return () => target.removeEventListener("wheel", onWheel);
  }, [target]);
}

export function useEditorSettings(): EditorSettings {
  return React.useSyncExternalStore(subscribe, read, () => DEFAULTS);
}
