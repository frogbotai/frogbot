'use client';

import { useEffect, useRef } from 'react';

import type { ChatRecordPanelProps } from '../../../chat/panel/entries.js';
import { useSidePanel } from '../../../components/side-panel-host.js';
import { RecordPanel } from '../panel/RecordPanel.client.js';
import { RecordPanelProvider, useRecordPanel } from '../panel/RecordPanelProvider.client.js';

function GuardSidePanel() {
  const sidePanel = useSidePanel();
  const { guard } = useRecordPanel();
  const setGuard = sidePanel?.setGuard;

  useEffect(() => {
    setGuard?.((proceed) => guard(proceed));

    return () => setGuard?.(undefined);
  }, [guard, setGuard]);

  return null;
}

/**
 * A record in the chat's side panel: the record panel's form and bar for any collection, with no
 * navigation away. Closing it, or opening something else over unsaved edits, asks first.
 */
export function ChatRecordPanel({ collection, id }: ChatRecordPanelProps) {
  const sidePanel = useSidePanel();
  const viewRef = useRef<HTMLElement>(null);

  return (
    <RecordPanelProvider collectionSlug={collection} onClose={() => sidePanel?.close()} record={id}>
      <GuardSidePanel />
      <RecordPanel viewRef={viewRef} />
    </RecordPanelProvider>
  );
}
