'use client';

import { createContext, type ReactNode } from 'react';

/** The view's own `NoResults` component, which replaces every built-in empty state when set. */
export const ViewNoResultsContext = createContext<ReactNode>(undefined);
