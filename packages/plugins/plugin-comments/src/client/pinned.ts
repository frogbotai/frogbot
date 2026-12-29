'use client';

import { useSyncExternalStore } from 'react';

import type { CommentsTarget } from '../shared.js';

const pinned = new Map<string, number>();
const listeners = new Set<() => void>();
const postCounts = new Map<string, number>();

/** The key the pinned box and the list of one record share. */
export function pinnedKey(target: Pick<CommentsTarget, 'collection' | 'documentId'>): string {
  return `${target.collection}:${String(target.documentId)}`;
}

function emit() {
  for (const listener of listeners) listener();
}

/** Marks a record's box as pinned in the panel footer until the returned function runs. */
export function registerPinned(key: string): () => void {
  pinned.set(key, (pinned.get(key) ?? 0) + 1);
  emit();

  return () => {
    const count = (pinned.get(key) ?? 1) - 1;

    if (count) pinned.set(key, count);
    else pinned.delete(key);
    emit();
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** Whether a pinned box is showing for the record, so its list leaves out its own box. */
export function usePinnedBox(key: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => pinned.has(key),
    () => false,
  );
}

/** Tells the record's list that the pinned box posted a comment. */
export function announcePosted(key: string): void {
  postCounts.set(key, (postCounts.get(key) ?? 0) + 1);
  emit();
}

/**
 * How many comments the record's pinned box has posted since the page loaded. A list that mounts
 * with a count above zero may be missing them, as when its tab opens again.
 */
export function usePostCount(key: string): number {
  return useSyncExternalStore(
    subscribe,
    () => postCounts.get(key) ?? 0,
    () => 0,
  );
}
