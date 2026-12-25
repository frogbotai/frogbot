'use client';

import { DefaultListView as PayloadDefaultListView } from '@payloadcms/ui';
import type { ListViewClientProps } from 'payload';

import { useAIListMenuItems } from '../../fields/AI/ListMenuItem.client.js';

/**
 * Payload's list view, with a bulk menu item for each AI field the user can run. Relationship
 * drawers and the hierarchy view use it; the collection's own list page uses the view frame.
 */
export function DefaultListView(props: ListViewClientProps) {
  const aiItems = useAIListMenuItems(props);

  return (
    <PayloadDefaultListView
      {...props}
      listMenuItems={[...(props.listMenuItems ?? []), ...aiItems]}
    />
  );
}
