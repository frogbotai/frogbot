'use client';

import { useRef, useState } from 'react';

import type { InlineAddPick } from '../inlineAdd/InlineAddPicker.client.js';
import type { BoardRow } from './BoardDocumentCard.js';

/** A card being typed or saved in a column before the server returns it. */
export type BoardDraft = {
  columnKey: string;
  error?: string;
  id: string;
  /** What the person picked for required fields, by path. */
  picks: Record<string, InlineAddPick>;
  /** `top` from the column header's "+", `bottom` from the footer's "+ Add". */
  position: 'bottom' | 'top';
  saving: boolean;
  title: string;
  /** Set once a save was tried, so missing required fields show. */
  tried: boolean;
};

/**
 * Inline cards for every column, saved through one queue per board so rapid adds keep the order
 * they were typed in: the collection's create hook reads the last order key, and parallel creates
 * would share it. `isReady` says whether a draft has every required value. The next draft keeps
 * the values picked for the last one, so several cards for one project need one pick. With
 * `keepSavedAbove`, `savedAbove` lists the cards a run of top drafts saved, in the order they were
 * typed, while the next one is open, so the board draws them above that draft. `onCreated` gets the
 * card saved just before in that run, so the new one can go below it.
 */
export function useInlineAdd({
  create,
  isReady = () => true,
  keepSavedAbove = false,
  onCreated,
}: {
  create: (draft: BoardDraft) => Promise<BoardRow>;
  isReady?: (draft: BoardDraft) => boolean;
  keepSavedAbove?: boolean;
  onCreated: (doc: BoardRow, draft: BoardDraft, after?: BoardRow['id']) => Promise<void> | void;
}) {
  const [drafts, setDrafts] = useState<BoardDraft[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const nextId = useRef(0);
  const current = useRef(drafts);
  const savedRef = useRef<Record<string, BoardRow['id'][]>>({});
  const [saved, setSaved] = useState(savedRef.current);

  const keepSaved = (next: Record<string, BoardRow['id'][]>) => {
    savedRef.current = next;
    setSaved(next);
  };

  const update = (next: (value: BoardDraft[]) => BoardDraft[]) => {
    current.current = next(current.current);
    setDrafts(current.current);
  };

  const patch = (id: string, value: Partial<BoardDraft>) =>
    update((list) => list.map((draft) => (draft.id === id ? { ...draft, ...value } : draft)));

  const open = (
    columnKey: string,
    position: BoardDraft['position'] = 'bottom',
    picks: BoardDraft['picks'] = {},
  ) => {
    const editing = current.current.find(
      (draft) =>
        draft.columnKey === columnKey &&
        draft.position === position &&
        !draft.saving &&
        !draft.error &&
        !draft.title,
    );

    if (editing) return;

    if (
      !current.current.some((draft) => draft.columnKey === columnKey && draft.position === 'top')
    ) {
      const { [columnKey]: _run, ...rest } = savedRef.current;

      keepSaved(rest);
    }

    nextId.current += 1;

    update((list) => [
      ...list,
      {
        columnKey,
        id: `draft-${nextId.current}`,
        picks,
        position,
        saving: false,
        title: '',
        tried: false,
      },
    ]);
  };

  const remove = (id: string) => update((list) => list.filter((draft) => draft.id !== id));

  const submit = (id: string, next: boolean) => {
    const draft = current.current.find((candidate) => candidate.id === id);
    if (!draft || draft.saving || !draft.title.trim()) return;

    if (!isReady(draft)) {
      patch(id, { tried: true });

      return;
    }

    const saving = { ...draft, error: undefined, saving: true, title: draft.title.trim() };

    patch(id, saving);
    if (next) open(draft.columnKey, draft.position, draft.picks);

    queue.current = queue.current.then(async () => {
      try {
        const doc = await create(saving);

        const run = savedRef.current[draft.columnKey] ?? [];
        const keep = keepSavedAbove && draft.position === 'top';

        remove(id);
        if (keep) keepSaved({ ...savedRef.current, [draft.columnKey]: [...run, doc.id] });

        await Promise.resolve(onCreated(doc, saving, keep ? run.at(-1) : undefined)).catch(
          () => undefined,
        );
      } catch (error) {
        patch(id, {
          error: error instanceof Error ? error.message : 'Could not save the card',
          saving: false,
        });
      }
    });
  };

  const pending: Record<string, number> = {};

  for (const draft of drafts) {
    if (draft.saving) pending[draft.columnKey] = (pending[draft.columnKey] ?? 0) + 1;
  }

  return {
    change: (id: string, title: string) => patch(id, { title }),
    drafts,
    open,
    pending,
    pick: (id: string, path: string, pick: InlineAddPick) => {
      const draft = current.current.find((candidate) => candidate.id === id);

      if (draft) patch(id, { picks: { ...draft.picks, [path]: pick } });
    },
    remove,
    savedAbove: (columnKey: string) =>
      drafts.some((draft) => draft.columnKey === columnKey && draft.position === 'top')
        ? (saved[columnKey] ?? [])
        : [],
    submit,
  };
}
