'use client';

import { useConfig } from '@payloadcms/ui';
import type { ClientCollectionConfig, PopulateType } from 'payload';
import { createContext, type ReactNode, useContext } from 'react';

import { getUseAsDone } from '../../records/state.js';
import { type ToggleResult, useToggleDone } from '../../records/useRecordState.js';
import type { CardRow } from '../RecordCard.js';

/** What every card block reads from the view around it. */
export type CardContextValue = {
  canToggleDone: boolean;
  collectionConfig: ClientCollectionConfig;
  collectionSlug: string;
  /** The built-in card's due date and start fields, by the name rule (`due`, `deadline`, `end`). */
  dates: { due?: string; start?: string };
  /** The field the board groups by: the column already says it, so cards leave it out. */
  groupBy?: string;
  /** Whether a record is done, counting a done toggle still saving. */
  isDone: (row: CardRow) => boolean;
  /** The collection's icon, drawn in place of a missing card image. */
  placeholderIcon?: ReactNode;
  toggleDone: (row: CardRow, done: boolean) => Promise<ToggleResult>;
  useAsDone?: string;
  userSlug: string;
};

const CardContext = createContext<CardContextValue | undefined>(undefined);

/** The view a card block sits in. Board and gallery provide it around their cards. */
export function useCardContext(): CardContextValue {
  const context = useContext(CardContext);

  if (!context) throw new Error('Card blocks render inside a board or gallery card.');

  return context;
}

/**
 * Hands card blocks (`RecordTitle`, `CardField`, `DueDate`, …) the collection, the done toggle and
 * the board's grouping, once for the whole view.
 */
export function CardProvider({
  canToggleDone,
  children,
  collectionSlug,
  dates = {},
  groupBy,
  onSave,
  placeholderIcon,
  populate,
}: {
  canToggleDone: boolean;
  children: ReactNode;
  collectionSlug: string;
  dates?: { due?: string; start?: string };
  groupBy?: string;
  /** Called with the record a done toggle saved. */
  onSave: (row: CardRow) => void;
  /** The collection's icon, drawn in place of a missing card image. */
  placeholderIcon?: ReactNode;
  /** Payload's `populate` for the card image's upload, sent with the done toggle. */
  populate?: PopulateType;
}) {
  const { config, getEntityConfig } = useConfig();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const useAsDone = getUseAsDone(collectionConfig);
  const { isDone, toggle } = useToggleDone<CardRow>({
    collectionSlug,
    onSaved: onSave,
    populate,
    useAsDone,
  });

  return (
    <CardContext.Provider
      value={{
        canToggleDone,
        collectionConfig,
        collectionSlug,
        dates,
        groupBy,
        isDone,
        placeholderIcon,
        toggleDone: toggle,
        useAsDone,
        userSlug: config.admin.user,
      }}
    >
      {children}
    </CardContext.Provider>
  );
}
