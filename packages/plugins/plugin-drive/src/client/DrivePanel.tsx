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
import { type ComponentType, useCallback, useEffect, useState } from 'react';

import type { DriveItem } from '../types.js';
import { type DriveAdapter, type DriveDetails, DriveRequestError } from './adapter.js';
import { DriveLoading } from './DriveLoading.js';
import { DriveSaveError } from './DriveSaveError.js';
import { fileKind, formatDate, formatSize, itemKey, toItem } from './format.js';
import { SharingEditor } from './SharingEditor.js';
import { useDriveDraft } from './use-drive-draft.js';

type PanelFile = { blob: Blob; mediaType: string; name: string; url: string };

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
  const id = item?.id;
  const key = item?.kind === 'file' && name ? `${item.id}:${name}` : undefined;

  useEffect(() => {
    if (!key || id === undefined || !name) return;

    const controller = new AbortController();
    let url: string | undefined;

    adapter
      .download({ kind: 'file', id }, controller.signal)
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
  }, [adapter, id, key, name, stored]);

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
  /** Lets adapters that provide access only on open inform the current listing. */
  onAccess?: (item: DriveItem, canEdit: boolean) => void;
  /** The folder's own page, for a folder's Open action. */
  onOpenFolder?: (folder: string) => void;
};

/**
 * What Drive's side panel shows for the open file, folder or artifact:
 * - Files: preview with the chat's file viewers
 * - Artifacts: live interactive editor/viewer for its registered `ArtifactKind` (Document, Page, Slides…)
 * - All items: Details and Sharing tabs
 */
export function DrivePanel(props: DrivePanelProps) {
  const panel = useSidePanel();
  const item = panelItem(panel?.entry);

  if (!panel || !item) return null;

  return <DrivePanelInner {...props} key={itemKey(item)} item={item} />;
}

function DrivePanelInner({
  item,
  adapter,
  artifactKinds,
  fileViewers = [],
  lastTab,
  onAccess,
  onChanged,
  onOpenFolder,
  onTabChange,
  tab: requestedTab,
  user,
}: DrivePanelProps & { item: DriveItem }) {
  const panel = useSidePanel();
  const { id, kind } = item;
  const key = itemKey(item);
  const [loaded, setDetails] = useState<{
    value?: DriveDetails;
    failed?: string;
    unavailable?: boolean;
  }>();

  const value = loaded?.value;
  const preview = usePreview(adapter, item, value?.name, value?.mimeType);
  const [tab, setTab] = useState<DrivePanelTabName>(lastTab ?? 'preview');
  const readOnly = !adapter.saveArtifact || Boolean(value?.deletedAt) || value?.canEdit === false;
  const changes = useDriveDraft(
    id,
    value?.artifact,
    readOnly ? undefined : adapter.saveArtifact,
    onChanged,
  );

  const currentArtifact = changes.draft;
  const [artifactActions, setArtifactActions] = useState<readonly ArtifactAction[]>([]);

  useEffect(() => {
    if (lastTab) setTab(lastTab);
  }, [lastTab]);

  useEffect(() => {
    if (requestedTab && requestedTab.key === key) setTab(requestedTab.tab);
  }, [key, requestedTab]);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    adapter.details({ kind, id }, controller.signal).then(
      (details) => {
        if (controller.signal.aborted) return;

        setDetails({ value: details });
        if (details.canEdit !== undefined) onAccess?.({ kind, id }, details.canEdit);

        if (!details.deletedAt && kind !== 'folder') {
          void adapter.mark(toItem(details), { opened: true }).catch(() => undefined);
        }
      },
      (failed: unknown) => {
        if (!controller.signal.aborted) {
          setDetails({
            unavailable:
              failed instanceof DriveRequestError &&
              (failed.status === 403 || failed.status === 404),
            failed: failed instanceof Error ? failed.message : 'This item could not be loaded.',
          });
        }
      },
    );

    return () => controller.abort();
  }, [adapter, attempt, id, kind, onAccess]);

  const noopPanelContext = useCallback(() => undefined, []);

  if (!panel) return null;

  if (loaded?.unavailable) {
    return (
      <div className="fb-drive-panel">
        <SidePanelBar title="Item unavailable" onClose={panel.close} />
        <div className="fb-drive-panel__notice" role="alert">
          <p>
            This item may have been removed or you may no longer have access. Check the link or ask
            the owner to share it with you.
          </p>
          <Button onClick={panel.close} size="sm" variant="outline">
            Back to Drive
          </Button>
        </div>
      </div>
    );
  }

  const file = preview?.file;
  const owned = value?.owner !== undefined && String(value.owner) === String(user);
  const hasPreview = item.kind === 'file' || item.kind === 'artifact';
  const shownTab = !hasPreview && tab === 'preview' ? 'details' : tab;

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
    item.kind === 'artifact' && shownTab === 'preview'
      ? artifactActions.filter((action) => action.primary)
      : [];

  const listedActions =
    item.kind === 'artifact' && shownTab === 'preview'
      ? artifactActions.filter((action) => !action.primary)
      : [];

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
          <SidePanelMenuItem
            onSelect={() => {
              panel.close();
              onOpenFolder(String(item.id));
            }}
          >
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
        title={
          value?.name ??
          (panel.entry?.label === String(id) ? 'Drive' : (panel.entry?.label ?? 'Drive'))
        }
      />
      {currentArtifact?.failure && value && artifactMeta ? (
        <DriveSaveError {...changes} title={value.name} kind={artifactMeta.kind} />
      ) : null}
      {loaded?.failed ? (
        <div className="fb-drive-panel__notice" role="alert">
          <p>{loaded.failed}</p>
          <Button
            onClick={() => {
              setDetails(undefined);
              setAttempt((previous) => previous + 1);
            }}
            size="sm"
            variant="outline"
          >
            Retry
          </Button>
        </div>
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
          <TabsList variant="outline">
            {hasPreview ? (
              <TabsTrigger variant="outline" value="preview">
                {item.kind === 'artifact' && ArtifactComponent && !readOnly ? 'Open' : 'Preview'}
              </TabsTrigger>
            ) : null}
            <TabsTrigger variant="outline" value="details">
              Details
            </TabsTrigger>
            <TabsTrigger variant="outline" value="sharing">
              Sharing
            </TabsTrigger>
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
                  readOnly={readOnly}
                  setActions={setArtifactActions}
                  setContent={changes.edit}
                  setPanelContext={noopPanelContext}
                  status={currentArtifact?.status ?? 'idle'}
                  streaming={false}
                />
              ) : (
                <div className="fb-drive-panel__artifact-fallback">
                  <p className="fb-drive-panel__notice">
                    This {fileKind(value).toLowerCase()} can’t be previewed here.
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
            {artifactMeta?.kind === 'slides' && value?.canShare !== false && !value?.deletedAt ? (
              <p className="fb-drive-panel__share-hint">
                Anyone with access can read speaker notes and skipped slides. To keep them private,
                export a copy with notes off.
              </p>
            ) : null}
            {value ? (
              <SharingEditor
                adapter={adapter}
                owner={owned ? 'You' : value.ownerLabel}
                ownerId={value.owner}
                editable={!value.deletedAt && value.canShare !== false}
                sharing={value.sharing}
                inherited={value.inherited}
                item={item}
                onSaved={(sharing) => {
                  setDetails({ value: { ...value, sharing } });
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
