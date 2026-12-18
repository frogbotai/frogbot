'use client';

import { useConfig, useModal } from '@payloadcms/ui';
import { useEffect, useRef } from 'react';

import type { ChatRecordPanelProps } from '../../../chat/panel/entries.js';
import { useChatPanelNav } from '../../../chat/panel/panel-nav.js';
import { ViewerNotice } from '../../../chat/panel/viewers/notice.js';
import { SidePanelBar } from '../../../components/side-panel-bar.js';
import { useSidePanel, useSidePanelLayer } from '../../../components/side-panel-host.js';
import { RecordPanel } from '../panel/RecordPanel.client.js';
import { RecordPanelProvider, useRecordPanel } from '../panel/RecordPanelProvider.client.js';
import { useRecordChanges } from '../records/useRecordChanges.js';

const SETTLE_MS = 300;

function LiveRecordBinding() {
  const { collectionSlug, reload, state } = useRecordPanel();
  const id = state.mode === 'edit' && state.collection === collectionSlug ? state.id : undefined;

  useRecordChanges({
    collections: id === undefined ? [] : [collectionSlug],
    onChange: ({ changes }) => {
      const change = [...changes]
        .reverse()
        .find((item) => item.operation === 'update' && String(item.id) === id);

      if (change) window.setTimeout(() => reload(change.id, change.updatedAt), SETTLE_MS);
    },
  });

  return null;
}

function SidePanelBinding() {
  const sidePanel = useSidePanel();
  const { guard } = useRecordPanel();
  const { modalState } = useModal();
  const setGuard = sidePanel?.setGuard;

  useSidePanelLayer(Object.values(modalState).some((modal) => modal?.isOpen));

  useEffect(() => {
    setGuard?.((proceed, options) => guard(proceed, options));

    return () => setGuard?.(undefined);
  }, [guard, setGuard]);

  return null;
}

/**
 * A record in the chat's side panel: the record panel's form and bar for any collection, with no
 * navigation away. Closing it, or opening something else over unsaved edits, asks first (an open
 * from the agent holds instead), and Esc closes a drawer or dialog inside it before the panel. With `view: 'preview'` it starts in Live
 * Preview where the collection has it. A save made elsewhere, such as by the agent, renders the
 * record again unless the form has unsaved edits, staying in the preview when it shows.
 */
export function ChatRecordPanel({ collection, id, view }: ChatRecordPanelProps) {
  const sidePanel = useSidePanel();
  const nav = useChatPanelNav();
  const { getEntityConfig } = useConfig();
  const viewRef = useRef<HTMLElement>(null);

  if (!getEntityConfig({ collectionSlug: collection })) {
    return (
      <div className="fb-chat-panel">
        <SidePanelBar
          back={nav.back}
          menu={nav.opened}
          onClose={() => sidePanel?.close()}
          title={sidePanel?.entry?.label}
        />
        <ViewerNotice>This record can&apos;t be shown.</ViewerNotice>
      </div>
    );
  }

  return (
    <RecordPanelProvider
      collectionSlug={collection}
      livePreview={view === 'preview'}
      onClose={() => sidePanel?.close()}
      record={id}
    >
      <SidePanelBinding />
      <LiveRecordBinding />
      <RecordPanel viewRef={viewRef} />
    </RecordPanelProvider>
  );
}
