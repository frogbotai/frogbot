'use client';

import { createContext, type ReactNode } from 'react';

/** The view's own state components, rendered on the server, for client views to show. */
export type ViewSlots = {
  /** Replaces the skeleton while the first records load. */
  Loading?: ReactNode;
  /** Replaces every built-in empty state. */
  NoResults?: ReactNode;
};

export const ViewSlotsContext = createContext<ViewSlots>({});
