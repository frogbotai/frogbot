'use client';

import {
  Fact,
  FactList,
  SidePanelBar,
  SidePanelMenuItem,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useSidePanel,
} from '@frogbotai/ui';
import { coreFileViewers, fileMediaType, FileView, type FileViewer } from '@frogbotai/ui/chat';
import { useEffect, useMemo, useState } from 'react';

import type { DriveItem } from '../types.js';
import type { DriveAdapter, DriveDetails } from './adapter.js';
import { DriveLoading } from './DriveLoading.js';
import { fileKind, formatDate, formatSize } from './format.js';
import { SharingEditor } from './SharingEditor.js';

type PanelFile = { blob: Blob; mediaType: string; name: string; url: string };

/** The Drive item a panel entry names, from `file:12` or `folder:7` in `?panel=`. */
export function panelItem(entry: { kind: string; id: string } | undefined): DriveItem | undefined {
  if (!entry || (entry.kind !== 'file' && entry.kind !== 'folder') || !entry.id) return undefined;

  return { kind: entry.kind, id: entry.id };
}

function usePreview(
  adapter: DriveAdapter,
  item: DriveItem | undefined,
  name: string | undefined,
  stored: string | null | undefined,
) {
  const [state, setState] = useState<{ key: string; file?: PanelFile; failed?: true }>();
  const key = item?.kind === 'file' && name ? `${item.id}:${name}` : undefined;

  useEffect(() => {
    if (!key || !item || !name) return;

    const controller = new AbortController();
    let url: string | undefined;

    adapter
      .download(item, controller.signal)
      .then(async (blob) => {
        const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());

        if (controller.signal.aborted) return;

        url = URL.createObjectURL(blob);

        setState({
          key,
          file: {
            blob,
            mediaType: fileMediaType({ head, mediaType: stored || blob.type, name }),
            name,
            url,
          },
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, failed: true });
      });

    return () => {
      controller.abort();

      if (url) URL.revokeObjectURL(url);
    };
  }, [adapter, item, key, name, stored]);

  return state?.key === key ? state : undefined;
}

/** A tab to show when the panel opens an item: Share opens straight on `sharing`. */
export type DrivePanelTab = { key: string; tab: DrivePanelTabName };

export type DrivePanelTabName = 'preview' | 'details' | 'sharing';

const TAB_NAMES: readonly DrivePanelTabName[] = ['preview', 'details', 'sharing'];

export type DrivePanelProps = {
  adapter: DriveAdapter;
  /**
   * The tab to show for the item `key` names, as `file:12`. A new object asks again, so Share on
   * the item already open still turns to its Sharing tab.
   */
  tab?: DrivePanelTab;
  /** The tab the person last picked, which the panel opens on until they pick another. */
  lastTab?: DrivePanelTabName;
  /** Called when the person picks a tab. */
  onTabChange?: (tab: DrivePanelTabName) => void;
  /** Viewers tried before the built-in ones. */
  fileViewers?: readonly FileViewer[];
  /** The signed-in person, to tell what they own. */
  user?: string | number;
  /** Called after sharing or anything else changes the item, so the list can refresh. */
  onChanged?: () => void;
  /** The folder's own page, for a folder's Open action. */
  onOpenFolder?: (folder: string) => void;
};

/**
 * What Drive's side panel shows for the open file or folder: a preview with the chat's file
 * viewers, its details, and who it's shared with.
 */
export function DrivePanel({
  adapter,
  fileViewers = [],
  lastTab,
  onChanged,
  onOpenFolder,
  onTabChange,
  tab: requestedTab,
  user,
}: DrivePanelProps) {
  const panel = useSidePanel();
  const entryKind = panel?.entry?.kind;
  const entryId = panel?.entry?.id;
  const item = useMemo(
    () => panelItem(entryKind && entryId ? { kind: entryKind, id: entryId } : undefined),
    [entryKind, entryId],
  );

  const [details, setDetails] = useState<{ key: string; value?: DriveDetails; failed?: string }>();
  const key = item ? `${item.kind}:${item.id}` : undefined;
  const loaded = details?.key === key ? details : undefined;
  const preview = usePreview(adapter, item, loaded?.value?.name, loaded?.value?.mimeType);
  const [tab, setTab] = useState<DrivePanelTabName>(lastTab ?? 'preview');

  useEffect(() => {
    if (lastTab) setTab(lastTab);
  }, [lastTab]);

  useEffect(() => {
    if (requestedTab && requestedTab.key === key) setTab(requestedTab.tab);
  }, [key, requestedTab]);

  useEffect(() => {
    if (!item || !key) return;

    const controller = new AbortController();

    adapter.details(item, controller.signal).then(
      (value) => setDetails({ key, value }),
      (failed: unknown) => {
        if (!controller.signal.aborted) {
          setDetails({
            key,
            failed: failed instanceof Error ? failed.message : 'This item could not be loaded.',
          });
        }
      },
    );

    return () => controller.abort();
  }, [adapter, item, key]);

  if (!panel || !item) return null;

  const value = loaded?.value;
  const file = preview?.file;
  const owned = value?.owner !== undefined && String(value.owner) === String(user);
  const shownTab = item.kind === 'folder' && tab === 'preview' ? 'details' : tab;

  const menu = (
    <>
      {file ? (
        <SidePanelMenuItem
          onSelect={() => {
            const link = document.createElement('a');

            link.href = file.url;
            link.download = file.name;
            link.click();
          }}
        >
          Download
        </SidePanelMenuItem>
      ) : null}
      {item.kind === 'folder' && onOpenFolder ? (
        <SidePanelMenuItem onSelect={() => onOpenFolder(String(item.id))}>
          Open folder
        </SidePanelMenuItem>
      ) : null}
    </>
  );

  return (
    <div className="fb-drive-panel">
      <SidePanelBar
        labels={{ expand: panel.expanded ? 'Collapse' : 'Expand' }}
        menu={file || item.kind === 'folder' ? menu : undefined}
        onClose={panel.close}
        onExpand={() => panel.setExpanded(!panel.expanded)}
        title={value?.name ?? panel.entry?.label ?? ''}
      />
      {loaded?.failed ? (
        <p className="fb-drive-panel__notice">{loaded.failed}</p>
      ) : (
        <Tabs
          className="fb-drive-panel__tabs"
          onValueChange={(value) => {
            const picked = TAB_NAMES.find((name) => name === value);

            if (!picked) return;

            setTab(picked);
            onTabChange?.(picked);
          }}
          value={shownTab}
        >
          <TabsList>
            {item.kind === 'file' ? <TabsTrigger value="preview">Preview</TabsTrigger> : null}
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="sharing">Sharing</TabsTrigger>
          </TabsList>
          {item.kind === 'file' ? (
            <TabsContent className="fb-drive-panel__preview" value="preview">
              {preview?.failed ? (
                <p className="fb-drive-panel__notice">This file couldn&apos;t be loaded.</p>
              ) : file ? (
                <FileView file={file} viewers={[...fileViewers, ...coreFileViewers]} />
              ) : (
                <DriveLoading className="fb-drive-panel__notice" label="Loading preview…" />
              )}
            </TabsContent>
          ) : null}
          <TabsContent value="details">
            {value ? (
              <FactList className="fb-drive-panel__facts">
                <Fact label="Type">{fileKind(value)}</Fact>
                {value.kind === 'file' ? (
                  <Fact label="Size">{formatSize(value.filesize)}</Fact>
                ) : null}
                <Fact label="Owner">{owned ? 'You' : (value.ownerLabel ?? null)}</Fact>
                <Fact label="Modified">{formatDate(value.updatedAt)}</Fact>
                <Fact label="Created">{formatDate(value.createdAt)}</Fact>
                {value.deletedAt ? (
                  <Fact label="In trash since">{formatDate(value.deletedAt)}</Fact>
                ) : null}
              </FactList>
            ) : (
              <DriveLoading className="fb-drive-panel__notice" />
            )}
          </TabsContent>
          <TabsContent value="sharing">
            {value ? (
              <SharingEditor
                adapter={adapter}
                owner={owned ? 'You' : value.ownerLabel}
                editable={!value.deletedAt}
                sharing={value.sharing}
                inherited={value.inherited}
                item={item}
                onSaved={(sharing) => {
                  setDetails({ key: key ?? '', value: { ...value, sharing } });
                  onChanged?.();
                }}
              />
            ) : (
              <DriveLoading className="fb-drive-panel__notice" />
            )}
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
