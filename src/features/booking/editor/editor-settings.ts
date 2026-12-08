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
}

const KEY = "streamline.booking-editor-settings";
const DEFAULTS: EditorSettings = { fadeOthers: true, fadeStrength: "strong", confirmDelete: true, showNumbers: true };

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

export function useEditorSettings(): EditorSettings {
  return React.useSyncExternalStore(subscribe, read, () => DEFAULTS);
}
