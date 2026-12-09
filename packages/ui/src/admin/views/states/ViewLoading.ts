'use client';

import { createContext } from 'react';

import type { ViewTab } from '../../elements/ViewTabs/index.client.js';

/** Tells the view frame which tab is loading, so it can show that view's skeleton meanwhile. */
export const ViewLoadingContext = createContext<(tab: ViewTab) => void>(() => {});
