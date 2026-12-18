'use client';

import {
  Button,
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
import type {
  ArtifactAction,
  ArtifactKinds,
  ArtifactSaveStatus,
  ArtifactViewProps,
} from '@frogbotai/ui/chat/artifacts';
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { DriveItem } from '../types.js';
import type { DriveAdapter, DriveDetails } from './adapter.js';
import { DriveLoading } from './DriveLoading.js';
import { fileKind, formatDate, formatSize } from './format.js';
import { SharingEditor } from './SharingEditor.js';

type PanelFile = { blob: Blob; mediaType: string; name: string; url: string };

const ARTIFACT_AUTOSAVE_MS = 800;

/** The Drive item a panel entry names, from `file:12`, `folder:7` or `artifact:4` in `?panel=`. */
export function panelItem(entry: { kind: string; id: string } | undefined): DriveItem | undefined {
  if (
    !entry ||
    (entry.kind !== 'file' && entry.kind !== 'folder' && entry.kind !== 'artifact') ||
    !entry.id
  ) {
    return undefined;
  }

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

const SAVE_LABELS: Partial<Record<ArtifactSaveStatus, string>> = {
  unsaved: 'Unsaved',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

export type DrivePanelProps = {
  adapter: DriveAdapter;
  /** Registered artifact kind components (e.g. Document, Page, Slides) for live editing in Drive. */
  artifactKinds?: ArtifactKinds;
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
 * What Drive's side panel shows for the open file, folder or artifact:
 * - Files: preview with the chat's file viewers
 * - Artifacts: live interactive editor/viewer for its registered `ArtifactKind` (Document, Page, Slides…)
 * - All items: Details and Sharing tabs
 */
export function DrivePanel({
  adapter,
  artifactKinds,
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
  const [artifactState, setArtifactState] = useState<{
    key: string;
    content: unknown;
    revision: number;
    status: ArtifactSaveStatus;
  }>();

  const [artifactActions, setArtifactActions] = useState<readonly ArtifactAction[]>([]);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latestRevision = useRef(1);

  useEffect(() => {
    if (lastTab) setTab(lastTab);
  }, [lastTab]);

  useEffect(() => {
    if (requestedTab && requestedTab.key === key) setTab(requestedTab.tab);
  }, [key, requestedTab]);

  useEffect(() => {
    setArtifactActions([]);
    clearTimeout(saveTimer.current);

    if (!item || !key) return;

    const controller = new AbortController();

    adapter.details(item, controller.signal).then(
      (value) => {
        setDetails({ key, value });

        if (value.kind === 'artifact' && value.artifact) {
          latestRevision.current = value.artifact.revision;

          setArtifactState({
            key,
            content: value.artifact.content,
            revision: value.artifact.revision,
            status: 'idle',
          });
        }
      },
      (failed: unknown) => {
        if (!controller.signal.aborted) {
          setDetails({
            key,
            failed: failed instanceof Error ? failed.message : 'This item could not be loaded.',
          });
        }
      },
    );

    return () => {
      controller.abort();
      clearTimeout(saveTimer.current);
    };
  }, [adapter, item, key]);

  const setArtifactContent = useCallback(
    (nextContent: unknown) => {
      if (!item || item.kind !== 'artifact' || !key) return;

      setArtifactState((current) => ({
        key,
        content: nextContent,
        revision: current?.key === key ? current.revision : latestRevision.current,
        status: adapter.saveArtifact ? 'unsaved' : 'idle',
      }));

      if (!adapter.saveArtifact) return;

      clearTimeout(saveTimer.current);

      saveTimer.current = setTimeout(() => {
        setArtifactState((current) =>
          current?.key === key ? { ...current, status: 'saving' } : current,
        );

        void adapter
          .saveArtifact?.(item.id, { content: nextContent, revision: latestRevision.current })
          .then(
            (saved) => {
              latestRevision.current = saved.revision;

              setArtifactState((current) =>
                current?.key === key
                  ? { ...current, revision: saved.revision, status: 'saved' }
                  : current,
              );

              onChanged?.();
            },
            () => {
              setArtifactState((current) =>
                current?.key === key ? { ...current, status: 'error' } : current,
              );
            },
          );
      }, ARTIFACT_AUTOSAVE_MS);
    },
    [adapter, item, key, onChanged],
  );

  const noopPanelContext = useCallback(() => undefined, []);

  if (!panel || !item) return null;

  const value = loaded?.value;
  const file = preview?.file;
  const owned = value?.owner !== undefined && String(value.owner) === String(user);
  const hasPreview = item.kind === 'file' || item.kind === 'artifact';
  const shownTab = !hasPreview && tab === 'preview' ? 'details' : tab;

  const currentArtifact = artifactState?.key === key ? artifactState : undefined;
  const artifactMeta = value?.artifact;
  const ArtifactComponent: ComponentType<ArtifactViewProps> | undefined =
    item.kind === 'artifact' && artifactMeta
      ? (artifactKinds?.[artifactMeta.kind] as ComponentType<ArtifactViewProps> | undefined)
      : undefined;

  const actionContext = {
    content: currentArtifact?.content ?? artifactMeta?.content,
    title: value?.name ?? null,
  };

  const primaryActions =
    item.kind === 'artifact' ? artifactActions.filter((action) => action.primary) : [];

  const listedActions =
    item.kind === 'artifact' ? artifactActions.filter((action) => !action.primary) : [];

  const saveLabel =
    item.kind === 'artifact' && currentArtifact ? SAVE_LABELS[currentArtifact.status] : undefined;

  const menu =
    file || item.kind === 'folder' || listedActions.length > 0 ? (
      <>
        {listedActions.map((action, index) => (
          <SidePanelMenuItem
            disabled={action.disabled}
            key={`${index}:${action.label}`}
            onSelect={() => void action.onSelect(actionContext)}
          >
            {action.label}
          </SidePanelMenuItem>
        ))}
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
    ) : undefined;

  const barStatus =
    saveLabel || primaryActions.length > 0 ? (
      <>
        {saveLabel ? (
          <span aria-live="polite" className="fb-drive-panel__save">
            {saveLabel}
          </span>
        ) : null}
        {primaryActions.map((action) => (
          <Button
            aria-label={action.label}
            disabled={action.disabled}
            key={action.label}
            onClick={() => void action.onSelect(actionContext)}
            size="sm"
            title={action.label}
            type="button"
            variant="ghost"
          >
            {action.label}
          </Button>
        ))}
      </>
    ) : undefined;

  return (
    <div className="fb-drive-panel">
      <SidePanelBar
        labels={{ expand: panel.expanded ? 'Collapse' : 'Expand' }}
        menu={menu}
        onClose={panel.close}
        onExpand={() => panel.setExpanded(!panel.expanded)}
        status={barStatus}
        title={value?.name ?? panel.entry?.label ?? ''}
      />
      {loaded?.failed ? (
        <p className="fb-drive-panel__notice">{loaded.failed}</p>
      ) : (
        <Tabs
          className="fb-drive-panel__tabs"
          onValueChange={(nextTab) => {
            const picked = TAB_NAMES.find((name) => name === nextTab);

            if (!picked) return;

            setTab(picked);
            onTabChange?.(picked);
          }}
          value={shownTab}
        >
          <TabsList>
            {hasPreview ? (
              <TabsTrigger value="preview">
                {item.kind === 'artifact' && ArtifactComponent ? 'Open' : 'Preview'}
              </TabsTrigger>
            ) : null}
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
          {item.kind === 'artifact' ? (
            <TabsContent
              className="fb-drive-panel__preview fb-drive-panel__artifact"
              value="preview"
            >
              {!value || !artifactMeta ? (
                <DriveLoading className="fb-drive-panel__notice" label="Loading artifact…" />
              ) : ArtifactComponent ? (
                <ArtifactComponent
                  artifact={{
                    id: String(value.id),
                    kind: artifactMeta.kind,
                    title: value.name,
                    revision: currentArtifact?.revision ?? artifactMeta.revision,
                    updatedBy: artifactMeta.updatedBy,
                  }}
                  content={currentArtifact ? currentArtifact.content : artifactMeta.content}
                  setActions={setArtifactActions}
                  setContent={setArtifactContent}
                  setPanelContext={noopPanelContext}
                  status={currentArtifact?.status ?? 'idle'}
                  streaming={false}
                />
              ) : (
                <div className="fb-drive-panel__artifact-fallback">
                  <p className="fb-drive-panel__notice">
                    {fileKind(value)} artifact loaded. Register its artifact viewer component to
                    edit it live here.
                  </p>
                </div>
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
