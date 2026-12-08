'use client';

import type { ReactNode } from 'react';

import { containsPage } from '../../../nav/activeLink.js';
import { useNavAdapter } from '../../../nav/adapter.js';
import { NavSection } from '../../../nav/NavSection.js';

export type CollectionGroupProps = {
  children: ReactNode;
  defaultCollapsed?: boolean;
  id: string;
  /** The pages the group links to; a visit to one opens the group without saving. */
  paths: string[];
  title: string;
};

/** A foldable group of collection links that opens for a visit to one of its pages. */
export function CollectionGroup({ children, paths, ...section }: CollectionGroupProps) {
  const { pathname } = useNavAdapter();

  return (
    <NavSection
      {...section}
      count={paths.length}
      forceOpen={paths.some((path) => containsPage(pathname, path))}
    >
      {children}
    </NavSection>
  );
}
