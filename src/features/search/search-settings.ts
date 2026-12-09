"use client";

import * as React from "react";

/** What search kind was last picked, kept for "Keep the last Looking for". */
export type SearchKindSetting = "all" | "items" | "boards" | "teams" | "people";

/** Search's own settings, kept in this browser. */
export interface SearchSettings {
  /** A task picked from the results opens in a pop-up over the page, not on its board. */
  openTasksInPopup: boolean;
  /** On a board, search starts in that board rather than everywhere. */
  startOnBoard: boolean;
  /** Archived tasks are searched from the start. */
  includeArchived: boolean;
  /** Search opens on the kind last picked, not All. */
  rememberKind: boolean;
  lastKind: SearchKindSetting;
  /** The Go to shortcuts under an empty search. */
  showGoTo: boolean;
}

export const SEARCH_SETTING_DEFAULTS: SearchSettings = { openTasksInPopup: false, startOnBoard: true, includeArchived: false, rememberKind: false, lastKind: "all", showGoTo: true };

const KEY = "streamline.search-settings";
/** Held here too, for a browser that refuses storage: kept for this visit only. */
let fallback: SearchSettings = SEARCH_SETTING_DEFAULTS;
let cachedRaw: string | null | undefined;
let cached: SearchSettings = SEARCH_SETTING_DEFAULTS;
const listeners = new Set<() => void>();

function read(): SearchSettings {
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
    cached = { ...SEARCH_SETTING_DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<SearchSettings>) : {}) };
  } catch {
    cached = SEARCH_SETTING_DEFAULTS;
  }
  return cached;
}

export function setSearchSetting<K extends keyof SearchSettings>(key: K, value: SearchSettings[K]) {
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

export function useSearchSettings(): SearchSettings {
  return React.useSyncExternalStore(subscribe, read, () => SEARCH_SETTING_DEFAULTS);
}
