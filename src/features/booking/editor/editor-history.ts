"use client";

import * as React from "react";

/** Changes this close together are one step of undo: a word typed is undone as a word, not a letter. */
export const HISTORY_MERGE_MS = 700;
/** How far back undo goes. */
export const HISTORY_LIMIT = 100;

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * The editor's undo and redo: every form the editor has held, a step at a
 * time. It is told each form as it changes (`record`), keyed by what would be
 * stored, so a change that makes no difference is not a step; a burst of
 * changes (typing) is one step. Undoing hands back the form to put in the
 * editor, which then reads as no change at all when it is recorded.
 */
export class DraftHistory<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastAt = 0;
  private state: HistoryState = { canUndo: false, canRedo: false };
  private listeners = new Set<() => void>();

  constructor(
    private present: T,
    private presentKey: string,
    private readonly keyOf: (value: T) => string,
  ) {}

  record(value: T, key: string, now = Date.now()): void {
    if (key === this.presentKey) {
      this.present = value;
      return;
    }
    if (this.past.length === 0 || now - this.lastAt > HISTORY_MERGE_MS) {
      this.past.push(this.present);
      if (this.past.length > HISTORY_LIMIT) this.past.shift();
    }
    this.lastAt = now;
    this.future = [];
    this.present = value;
    this.presentKey = key;
    this.emit();
  }

  undo(): T | null {
    const previous = this.past.pop();
    if (previous === undefined) return null;
    this.future.push(this.present);
    return this.travel(previous);
  }

  redo(): T | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(this.present);
    return this.travel(next);
  }

  private travel(to: T): T {
    this.present = to;
    this.presentKey = this.keyOf(to);
    // The next change starts a step of its own, however soon it comes.
    this.lastAt = 0;
    this.emit();
    return to;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = (): HistoryState => this.state;

  private emit() {
    const canUndo = this.past.length > 0;
    const canRedo = this.future.length > 0;
    if (canUndo !== this.state.canUndo || canRedo !== this.state.canRedo) this.state = { canUndo, canRedo };
    for (const listener of this.listeners) listener();
  }
}

/** Undo and redo over `value`; `undo` and `redo` hand back the value to put in its place, or null. */
export function useDraftHistory<T>(value: T, key: string, keyOf: (value: T) => string) {
  const [store] = React.useState(() => new DraftHistory(value, key, keyOf));
  React.useEffect(() => store.record(value, key), [store, value, key]);
  const state = React.useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return { ...state, undo: () => store.undo(), redo: () => store.redo() };
}
