'use client';

import { type ComponentType, useEffect, useState } from 'react';

import { DropdownMenuSeparator } from '../../components/dropdown-menu.js';
import { SidePanelBar, SidePanelMenuItem } from '../../components/side-panel-bar.js';
import {
  type SidePanelEntry,
  useSidePanel,
  useSidePanelSheet,
} from '../../components/side-panel-host.js';
import { downloadBlob } from '../../lib/download-blob.js';
import type { ChatPlatformAdapter } from '../adapter.js';
import { ArtifactPanel } from '../artifacts/artifact-panel.js';
import { useChatProvider } from '../provider.js';
import { useSaveFile } from '../use-save-file.js';
import { canCopyImage, copyImage } from './copy-image.js';
import { coreFileViewers } from './core-viewers.js';
import {
  assetFromEntry,
  type ChatRecordPanelProps,
  isLocalFile,
  recordFromEntry,
} from './entries.js';
import { FileView } from './file-view.js';
import { useChatPanelNav } from './panel-nav.js';
import { ToolPanel } from './tool-panel.js';
import { usePanelFile } from './use-panel-file.js';
import { ViewerLoading, ViewerNotice } from './viewers/notice.js';

const OFFICE_NAME = /\.(?:docx|pptx|xlsx)$/i;

function textName(name: string): string {
  return OFFICE_NAME.test(name) ? `${name.replace(/\.[^.]+$/, '')}.txt` : name;
}

async function loadFile(
  entry: SidePanelEntry,
  adapter: ChatPlatformAdapter,
  signal: AbortSignal,
): Promise<{ blob: Blob; mediaType: string; name: string }> {
  if (isLocalFile(entry.data)) {
    const { blob, name } = entry.data;

    return { blob, mediaType: blob.type || 'text/plain', name };
  }

  const asset = assetFromEntry(entry);

  if (entry.data !== undefined || !asset || !adapter.readAttachment) {
    throw new Error('File unavailable');
  }

  const stored = await adapter.readAttachment(asset, { as: 'blob', signal });
  const name = entry.label === entry.id ? stored.filename : entry.label;

  if ('text' in stored) {
    const mediaType = stored.mediaType.startsWith('text/') ? stored.mediaType : 'text/plain';

    return {
      blob: new Blob([stored.text], { type: mediaType }),
      mediaType,
      name: textName(name),
    };
  }

  return { blob: stored.blob, mediaType: stored.mediaType, name };
}

function CloseUnknown({ close }: { close: () => void }) {
  useEffect(() => close(), [close]);

  return null;
}

/**
 * What the chat's side panel shows for the open entry: files with the first matching file viewer
 * (the app's `fileViewers`, then core's), and records with the app's `recordPanel`, which brings
 * its own bar and fills it from `useChatPanelNav`. The bar's ••• menu lists everything opened in
 * this chat.
 */
export function ChatPanel() {
  const panel = useSidePanel();
  const provider = useChatProvider();
  const entry = panel?.entry;
  const nav = useChatPanelNav();
  const sheet = useSidePanelSheet();
  const { label: saveLabel, notice, save } = useSaveFile();
  const [copied, setCopied] = useState<{ id: string; text: string }>();
  const adapter = provider?.adapter;
  const loaded = usePanelFile(
    adapter && entry?.kind === 'asset' ? entry.id : undefined,
    async (signal) => {
      if (!adapter || !entry) throw new Error('File unavailable');

      return loadFile(entry, adapter, signal);
    },
  );

  const loadedName = loaded?.file?.name;

  useEffect(() => {
    if (panel && entry && loadedName !== undefined && loadedName !== entry.label) {
      void panel.open({ ...entry, label: loadedName });
    }
  }, [entry, loadedName, panel]);

  if (!panel || !entry) return null;

  if (entry.kind === 'artifact') return <ArtifactPanel key={entry.id} entry={entry} />;

  if (entry.kind === 'tool') return <ToolPanel key={entry.id} entry={entry} />;

  if (entry.kind !== 'asset' && entry.kind !== 'record') {
    return <CloseUnknown close={panel.close} />;
  }

  const record = recordFromEntry(entry);
  const RecordPanel: ComponentType<ChatRecordPanelProps> | undefined = provider?.recordPanel;

  if (record && RecordPanel) return <RecordPanel {...record} />;

  const file = loaded?.file;
  const viewers = [...(provider?.fileViewers ?? []), ...coreFileViewers];
  const status = copied?.id === entry.id ? copied.text : notice;

  const menu =
    nav.opened || file ? (
      <>
        {file ? (
          <SidePanelMenuItem onSelect={() => downloadBlob(file.blob, file.name)}>
            {file.mediaType.startsWith('image/') ? 'Download image' : 'Download'}
          </SidePanelMenuItem>
        ) : null}
        {file && canCopyImage(file.mediaType) ? (
          <SidePanelMenuItem
            onSelect={() => {
              const id = entry.id;

              copyImage(file.blob).then(
                () => setCopied({ id, text: 'Copied image.' }),
                () => setCopied({ id, text: 'Failed to copy image.' }),
              );
            }}
          >
            Copy image
          </SidePanelMenuItem>
        ) : null}
        {file && save ? (
          <SidePanelMenuItem
            onSelect={() => {
              setCopied(undefined);
              save(new File([file.blob], file.name, { type: file.mediaType }));
            }}
          >
            {saveLabel}
          </SidePanelMenuItem>
        ) : null}
        {file && nav.opened ? <DropdownMenuSeparator /> : null}
        {nav.opened}
      </>
    ) : undefined;

  return (
    <div className="fb-chat-panel">
      <SidePanelBar
        back={nav.back}
        labels={{ expand: panel.expanded ? 'Collapse' : 'Expand' }}
        menu={menu}
        onClose={panel.close}
        onExpand={sheet ? undefined : () => panel.setExpanded(!panel.expanded)}
        title={file?.name ?? entry.label}
      />
      {file && status ? (
        <p className="fb-chat-panel__saved" role="status">
          {status}
        </p>
      ) : null}
      <div className="fb-chat-panel__body">
        {entry.kind !== 'asset' ? (
          <ViewerNotice>This can&apos;t be shown here.</ViewerNotice>
        ) : loaded?.failed ? (
          <ViewerNotice>This file couldn&apos;t be loaded.</ViewerNotice>
        ) : file ? (
          <FileView file={file} viewers={viewers} />
        ) : (
          <ViewerLoading />
        )}
      </div>
    </div>
  );
}
