'use client';

import { useEffect, useSyncExternalStore } from 'react';

import type { MediaFile } from '../types.js';

/** A file offered by `choose_media`, as the call's input names it. */
export type Item = Pick<MediaFile, 'collection' | 'id' | 'alt' | 'pointer'>;

/** A `choose_media` call waiting for the person: what it offers, and how to answer it. */
export type Choice = { items: readonly Item[]; choose: (item: Item) => Promise<void> };

const waiting = new Map<string, Choice>();
const listeners = new Set<() => void>();
let snapshot: readonly Choice[] = [];

function changed() {
  snapshot = [...waiting.values()];
  listeners.forEach((listener) => listener());
}

export const itemKey = ({ collection, id }: Pick<Item, 'collection' | 'id'>) =>
  `${collection}/${String(id)}`;

/** Offers call `id`'s choice to every gallery while the calling card is mounted and can answer. */
export function useOfferChoice(id: string, choice: Choice | undefined): void {
  useEffect(() => {
    if (!choice) return;

    waiting.set(id, choice);
    changed();

    return () => {
      if (waiting.get(id) !== choice) return;

      waiting.delete(id);
      changed();
    };
  }, [choice, id]);
}

/** The newest waiting choice that offers `item`, so a gallery can show **Use this** on it. */
export function useChoiceFor(item: Item | undefined): Choice | undefined {
  const choices = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => snapshot,
    () => snapshot,
  );

  if (!item) return undefined;
  const key = itemKey(item);

  return [...choices]
    .reverse()
    .find((choice) => choice.items.some((offered) => itemKey(offered) === key));
}
