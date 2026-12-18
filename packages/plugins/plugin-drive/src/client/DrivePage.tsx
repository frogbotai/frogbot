'use client';

import './styles.css';

import {
  Alert,
  Button,
  ConfirmationDialog,
  Dropzone,
  EmptyState,
  SidePanelHost,
  SidePanelProvider,
  UploadProgress,
  useSidePanel,
} from '@frogbotai/ui';
import type { FileViewer } from '@frogbotai/ui/chat';
import type { ArtifactKinds } from '@frogbotai/ui/chat/artifacts';
import { FolderIcon } from '@frogbotai/ui/icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type {
  DriveArtifactKindInfo,
  DriveEntry,
  DriveItem,
  DriveTypeFilter,
  DriveView,
} from '../types.js';
import type { DriveAdapter, DriveLocation } from './adapter.js';
import { DRIVE_VIEWS, DriveHeader } from './DriveHeader.js';
import { type DriveItemAction, DriveItems } from './DriveItems.js';
import { DriveLoading } from './DriveLoading.js';
import { DrivePanel, type DrivePanelTab, type DrivePanelTabName } from './DrivePanel.js';
import { FolderPicker } from './FolderPicker.js';
import { itemKey, toItem } from './format.js';
import { NameDialog } from './NameDialog.js';
import { readLocation, useDriveList, useUploads, writeLocation } from './use-drive.js';

const PREFERENCE_KEY = 'frogbot:drive';

type DrivePreference = { layout?: 'list' | 'grid'; panelTab?: DrivePanelTabName };

function readPreference(value: unknown): DrivePreference {
  if (!value || typeof value !== 'object') return {};

  const { layout, panelTab } = value as Record<string, unknown>;

  return {
    ...(layout === 'grid' || layout === 'list' ? { layout } : {}),
    ...(panelTab === 'preview' || panelTab === 'details' || panelTab === 'sharing'
      ? { panelTab }
      : {}),
  };
}

export type DrivePageProps = {
  adapter: DriveAdapter;
  /** Registered artifact kind components for live viewing and editing inside Drive's side panel. */
  artifactKinds?: ArtifactKinds;
  /** Where the page opens when it renders on the server, from the URL's query. Defaults to the URL. */
  initialLocation?: DriveLocation;
  /** Viewers tried before the built-in ones when a file opens in the panel. */
  fileViewers?: readonly FileViewer[];
  className?: string;
};

function viewTitle(view: DriveView): string {
  if (view === 'all') return 'Drive';

  return DRIVE_VIEWS.find((entry) => entry.view === view)?.label ?? 'Drive';
}

function pluralLabel(label: string): string {
  if (label.endsWith('s')) return label;

  return `${label}s`;
}

function DriveBody({ adapter, artifactKinds, fileViewers, initialLocation }: DrivePageProps) {
  const panel = useSidePanel();
  const [location, setLocation] = useState<DriveLocation>(() => initialLocation ?? readLocation());
  const [saved, setSaved] = useState<DrivePreference>({});
  const layout = saved.layout ?? 'grid';
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string>();
  const [panelTab, setPanelTab] = useState<DrivePanelTab>();
  const [notice, setNotice] = useState<{
    text: string;
    tone: 'default' | 'destructive';
    undo?: () => Promise<unknown>;
  }>();

  const [moving, setMoving] = useState<DriveItem[]>();
  const [deleting, setDeleting] = useState<DriveItem[]>();
  const [user, setUser] = useState<string | number>();
  const [configuredKinds, setConfiguredKinds] = useState<DriveArtifactKindInfo[]>([]);
  const [naming, setNaming] = useState(false);
  const searchedFrom = useRef<string | undefined>(undefined);
  const picked = useRef<DrivePreference>({});

  const activeView: DriveView = location.folder ? 'all' : (location.view ?? 'all');
  const effectiveLocation = useMemo<DriveLocation>(
    () => ({
      ...location,
      ...(location.folder ? {} : { view: activeView }),
    }),
    [activeView, location],
  );

  const list = useDriveList(adapter, effectiveLocation);
  const uploads = useUploads(adapter, {
    onUploaded: list.reload,
    onNotice: (text) => setNotice({ text, tone: 'default' }),
  });

  const inTrash = activeView === 'trash';
  const canWrite = (activeView === 'all' || activeView === 'yours') && !location.q;
  const parent = canWrite ? location.folder : undefined;
  const activeType: DriveTypeFilter = location.type ?? 'all';

  useEffect(() => {
    adapter.preferences?.get(PREFERENCE_KEY).then(
      (value) => {
        const merged = { ...readPreference(value), ...picked.current };

        setSaved(merged);

        if (Object.keys(picked.current).length) {
          adapter.preferences?.set(PREFERENCE_KEY, merged).catch(() => undefined);
        }
      },
      () => undefined,
    );

    adapter.config().then(
      ({ artifactKinds: kinds, user: id }) => {
        setUser(id);
        setConfiguredKinds(kinds ?? []);
      },
      () => undefined,
    );

    const pop = () => setLocation(readLocation());

    window.addEventListener('popstate', pop);

    return () => window.removeEventListener('popstate', pop);
  }, [adapter]);

  const remember = (next: DrivePreference) => {
    const value = { ...saved, ...next };

    picked.current = { ...picked.current, ...next };

    setSaved(value);
    adapter.preferences?.set(PREFERENCE_KEY, value).catch(() => undefined);
  };

  const go = useCallback((next: DriveLocation, options?: { replace?: boolean }) => {
    writeLocation(next, options);
    setLocation(next);
    setSelected(new Set());
  }, []);

  const run = useCallback(
    async (task: () => Promise<unknown>, done?: string, undo?: () => Promise<unknown>) => {
      try {
        await task();

        if (done) setNotice({ text: done, tone: 'default', ...(undo ? { undo } : {}) });
      } catch (failed) {
        setNotice({
          text: failed instanceof Error ? failed.message : 'Something went wrong.',
          tone: 'destructive',
        });
      } finally {
        setSelected(new Set());
        list.reload();
      }
    },
    [list],
  );

  const open = (entry: DriveEntry) => {
    if (entry.kind === 'folder' && !inTrash) {
      go({ folder: String(entry.id), sort: location.sort });

      return;
    }

    panel?.open({ kind: entry.kind, id: String(entry.id), label: entry.name });

    if (!inTrash) void adapter.mark(toItem(entry), { opened: true }).catch(() => undefined);
  };

  const trash = (entries: DriveEntry[]) => {
    const items = entries.map(toItem);

    void run(
      () => adapter.trash(items),
      entries.length === 1
        ? `Moved “${entries[0]?.name}” to the trash.`
        : `Moved ${entries.length} items to the trash.`,
      () => adapter.restore(items),
    );
  };

  const moveWithUndo = (items: DriveItem[], to: string | null, label: string) => {
    const previousParents = new Map<string, string | null>();

    for (const item of items) {
      const match = list.items.find((entry) => itemKey(entry) === itemKey(item));

      previousParents.set(itemKey(item), match?.parent ? String(match.parent) : null);
    }

    const undo = async () => {
      const byParent = new Map<string | null, DriveItem[]>();

      for (const item of items) {
        const back = previousParents.get(itemKey(item)) ?? null;
        const group = byParent.get(back) ?? [];

        group.push(item);
        byParent.set(back, group);
      }

      for (const [back, group] of byParent) {
        await adapter.move(group, back);
      }
    };

    void run(() => adapter.move(items, to), label, undo);
  };

  const actions = (entry: DriveEntry): DriveItemAction[] => {
    const item = toItem(entry);

    if (inTrash) {
      return [
        {
          label: 'Restore',
          onSelect: () => void run(() => adapter.restore([item]), `Restored “${entry.name}”.`),
        },
        {
          label: 'Delete forever',
          destructive: true,
          separated: true,
          onSelect: () => setDeleting([item]),
        },
      ];
    }

    return [
      { label: 'Open', onSelect: () => open(entry) },
      {
        label: 'Share',
        onSelect: () => {
          setPanelTab({ key: itemKey(entry), tab: 'sharing' });
          panel?.open({ kind: entry.kind, id: String(entry.id), label: entry.name });
        },
      },
      { label: 'Rename', onSelect: () => setRenaming(itemKey(entry)) },
      { label: 'Move to…', onSelect: () => setMoving([item]) },
      {
        label: entry.starred ? 'Remove from Starred' : 'Add to Starred',
        onSelect: () => void run(() => adapter.mark(item, { starred: !entry.starred })),
      },
      {
        label: 'Move to trash',
        destructive: true,
        separated: true,
        onSelect: () => trash([entry]),
      },
    ];
  };

  const chosen = list.items.filter((entry) => selected.has(itemKey(entry)));

  const creatableKinds = useMemo(
    () => configuredKinds.filter((kind) => kind.canCreate),
    [configuredKinds],
  );

  const newArtifact = (kind: DriveArtifactKindInfo) => {
    if (!adapter.createArtifact) return;

    void run(async () => {
      const entry = await adapter.createArtifact!({
        kind: kind.slug,
        folder: parent ?? null,
      });

      panel?.open({ kind: 'artifact', id: String(entry.id), label: entry.name });
    });
  };

  const newMarkdownFallback = () =>
    void run(async () => {
      const { entry } = await adapter.upload(
        new File([''], 'Untitled document.md', { type: 'text/markdown' }),
        parent,
      );

      panel?.open({ kind: 'file', id: String(entry.id), label: entry.name });
    });

  const typeChips = useMemo<{ value: DriveTypeFilter; label: string }[]>(() => {
    const chips: { value: DriveTypeFilter; label: string }[] = [{ value: 'all', label: 'All' }];

    for (const kind of configuredKinds) {
      chips.push({ value: `artifact:${kind.slug}`, label: pluralLabel(kind.label) });
    }

    chips.push(
      { value: 'image', label: 'Images' },
      { value: 'pdf', label: 'PDFs' },
      { value: 'file', label: 'Files' },
    );

    return chips;
  }, [configuredKinds]);

  const crumbs = useMemo(
    () => [
      {
        key: 'root',
        label: location.folder ? 'Drive' : viewTitle(activeView),
        title: location.folder ? 'Drive' : viewTitle(activeView),
        onSelect: () =>
          go({
            ...(activeView === 'all' ? {} : { view: activeView }),
            ...(location.sort ? { sort: location.sort } : {}),
          }),
      },
      ...(location.folder
        ? list.breadcrumb.map((crumb) => ({
            key: String(crumb.id),
            label: crumb.name,
            title: crumb.name,
            onSelect: () => go({ folder: String(crumb.id), sort: location.sort }),
          }))
        : []),
    ],
    [activeView, go, list.breadcrumb, location.folder, location.sort],
  );

  const onSearch = (q: string) => {
    if (q && !location.q) searchedFrom.current = location.folder;

    const folder = q ? undefined : (location.folder ?? searchedFrom.current);

    if (!q) searchedFrom.current = undefined;

    go({ ...location, q: q || undefined, folder }, { replace: Boolean(location.q) && Boolean(q) });
  };

  return (
    <div className="fb-drive__layout">
      <section className="fb-drive__main">
        <DriveHeader
          activeType={activeType}
          activeView={activeView}
          canCreateArtifact={Boolean(adapter.createArtifact)}
          canWrite={canWrite}
          creatableKinds={creatableKinds}
          crumbs={crumbs}
          inTrash={inTrash}
          layout={layout}
          location={location}
          onGo={go}
          onNewArtifact={newArtifact}
          onNewFolder={() => setNaming(true)}
          onNewMarkdownFallback={newMarkdownFallback}
          onSearch={onSearch}
          onToggleLayout={() => remember({ layout: layout === 'list' ? 'grid' : 'list' })}
          onUpload={(folder) => uploads.pick(parent, folder)}
          searchPlaceholder={
            location.folder && list.breadcrumb.at(-1)?.name
              ? `Search ${list.breadcrumb.at(-1)?.name}`
              : 'Search Drive'
          }
          typeChips={typeChips}
        />

        {chosen.length > 0 ? (
          <div aria-label="Selection" className="fb-drive__selection" role="toolbar">
            <span>{chosen.length} selected</span>
            {inTrash ? (
              <>
                <Button
                  onClick={() => void run(() => adapter.restore(chosen.map(toItem)), 'Restored.')}
                  size="sm"
                  variant="outline"
                >
                  Restore
                </Button>
                <Button
                  onClick={() => setDeleting(chosen.map(toItem))}
                  size="sm"
                  variant="destructive"
                >
                  Delete forever
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => setMoving(chosen.map(toItem))} size="sm" variant="outline">
                  Move to…
                </Button>
                <Button onClick={() => trash(chosen)} size="sm" variant="outline">
                  Move to trash
                </Button>
              </>
            )}
            <Button onClick={() => setSelected(new Set())} size="sm" variant="ghost">
              Clear
            </Button>
          </div>
        ) : null}

        {notice ? (
          <Alert className="fb-drive__notice" variant={notice.tone}>
            <span>{notice.text}</span>
            {notice.undo ? (
              <Button
                onClick={() => {
                  const undo = notice.undo;

                  setNotice(undefined);

                  if (undo) void run(undo, 'Undone.');
                }}
                size="sm"
                variant="ghost"
              >
                Undo
              </Button>
            ) : null}
            <Button onClick={() => setNotice(undefined)} size="sm" variant="ghost">
              Dismiss
            </Button>
          </Alert>
        ) : null}

        <Dropzone
          className="fb-drive__content"
          disabled={!canWrite}
          label={`Drop files to upload to ${crumbs.at(-1)?.title ?? 'Drive'}`}
          onFiles={(files) => uploads.start(files, parent)}
        >
          {list.error ? (
            <EmptyState description={list.error} title="Drive couldn't load" />
          ) : !list.loaded ? (
            <DriveLoading className="fb-drive__loading" />
          ) : list.loaded && list.items.length === 0 ? (
            <EmptyState
              description={
                inTrash
                  ? 'Items in the trash are deleted for good after 30 days.'
                  : activeType !== 'all'
                    ? 'Nothing of this type yet. Show all types or create one with New.'
                    : canWrite
                      ? 'Drop files here, or use New to create a folder or artifact.'
                      : undefined
              }
              icon={<FolderIcon />}
              title={
                location.q ? 'Nothing matches' : inTrash ? 'The trash is empty' : 'Nothing here yet'
              }
            />
          ) : (
            <DriveItems
              actions={actions}
              dateLabel={inTrash ? 'Trashed' : 'Modified'}
              items={list.items}
              layout={layout}
              onMove={
                inTrash
                  ? undefined
                  : (items, to) => moveWithUndo(items, String(to.id), `Moved to “${to.name}”.`)
              }
              onOpen={open}
              onRename={(entry, name) => void run(() => adapter.rename(toItem(entry), name))}
              onRenaming={setRenaming}
              onSelect={setSelected}
              onTrash={inTrash ? () => undefined : trash}
              renaming={renaming}
              selected={selected}
              showLocation={activeView === 'recent' || activeView === 'starred'}
            />
          )}
          {list.nextCursor ? (
            <div className="fb-drive__more-row">
              <Button onClick={list.more} variant="outline">
                Show more
              </Button>
            </div>
          ) : null}
        </Dropzone>
      </section>
      <SidePanelHost label="Drive panel" storageKey="fb-drive-panel-width">
        <DrivePanel
          adapter={adapter}
          artifactKinds={artifactKinds}
          lastTab={saved.panelTab}
          onTabChange={(tab) => remember({ panelTab: tab })}
          tab={panelTab}
          fileViewers={fileViewers}
          onChanged={list.reload}
          onOpenFolder={(folder) => go({ folder })}
          user={user}
        />
      </SidePanelHost>
      <div className="fb-drive__uploads">
        <UploadProgress onDismiss={uploads.clear} uploads={uploads.items} />
      </div>
      <FolderPicker
        adapter={adapter}
        confirmLabel="Move here"
        exclude={moving}
        onOpenChange={(next) => !next && setMoving(undefined)}
        onPick={(to) => {
          const items = moving ?? [];

          setMoving(undefined);
          moveWithUndo(items, to, 'Moved.');
        }}
        open={moving !== undefined}
        title={moving?.length === 1 ? 'Move 1 item' : `Move ${moving?.length ?? 0} items`}
      />
      <NameDialog
        label="Folder name"
        onDone={(name) => {
          setNaming(false);

          if (name) void run(() => adapter.createFolder(name, parent), `Created “${name}”.`);
        }}
        open={naming}
        title="New folder"
        initial="Untitled folder"
      />
      <ConfirmationDialog
        description="They're deleted for good, with everything inside the folders. This can't be undone."
        primaryButtonText="Delete forever"
        secondaryButtonText="Cancel"
        onConfirm={() => {
          const items = deleting ?? [];

          setDeleting(undefined);
          void run(() => adapter.remove(items), 'Deleted for good.');
        }}
        onOpenChange={(next) => !next && setDeleting(undefined)}
        open={deleting !== undefined}
        title={
          deleting?.length === 1
            ? 'Delete 1 item forever?'
            : `Delete ${deleting?.length ?? 0} items forever?`
        }
      />
    </div>
  );
}

/**
 * Drive's unified workspace: top tabs (All, Yours, Shared with me, Recent, Starred, Trash),
 * type filters, breadcrumbs, + New (folders, uploads, and registered artifacts like Documents,
 * Pages and Slides), grid-first thumbnails with folders above items, drag-to-move with Undo,
 * and a side panel that previews files and opens live artifact editors.
 */
export function DrivePage({ className, ...props }: DrivePageProps) {
  return (
    <SidePanelProvider>
      <div className={`fb-drive${className ? ` ${className}` : ''}`}>
        <DriveBody {...props} />
      </div>
    </SidePanelProvider>
  );
}
