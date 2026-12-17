'use client';

import './styles.css';

import {
  Alert,
  Breadcrumb,
  Button,
  ConfirmationDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dropzone,
  EmptyState,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SidePanelHost,
  SidePanelProvider,
  UploadProgress,
  useSidePanel,
} from '@frogbotai/ui';
import type { FileViewer } from '@frogbotai/ui/chat';
import {
  ClockIcon,
  DashboardIcon,
  DeleteIcon,
  FolderIcon,
  ListIcon,
  PeopleIcon,
  PlusSignIcon,
  StarIcon,
} from '@frogbotai/ui/icons';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { DriveEntry, DriveItem, DriveView } from '../types.js';
import type { DriveAdapter, DriveLocation } from './adapter.js';
import { type DriveItemAction, DriveItems } from './DriveItems.js';
import { DriveLoading } from './DriveLoading.js';
import { DrivePanel, type DrivePanelTab, type DrivePanelTabName } from './DrivePanel.js';
import { FolderPicker } from './FolderPicker.js';
import { itemKey, toItem } from './format.js';
import { NameDialog } from './NameDialog.js';
import { readLocation, useDriveList, useUploads, writeLocation } from './use-drive.js';

const VIEWS: { view: DriveView | undefined; label: string; icon: typeof FolderIcon }[] = [
  { view: undefined, label: 'My Drive', icon: FolderIcon },
  { view: 'shared', label: 'Shared with me', icon: PeopleIcon },
  { view: 'recent', label: 'Recent', icon: ClockIcon },
  { view: 'starred', label: 'Starred', icon: StarIcon },
  { view: 'trash', label: 'Trash', icon: DeleteIcon },
];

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
  /** Where the page opens when it renders on the server, from the URL's query. Defaults to the URL. */
  initialLocation?: DriveLocation;
  /** Viewers tried before the built-in ones when a file opens in the panel. */
  fileViewers?: readonly FileViewer[];
  className?: string;
};

function viewTitle(view: DriveView | undefined): string {
  return VIEWS.find((entry) => entry.view === view)?.label ?? 'My Drive';
}

function DriveBody({ adapter, fileViewers, initialLocation }: DrivePageProps) {
  const panel = useSidePanel();
  const [location, setLocation] = useState<DriveLocation>(() => initialLocation ?? readLocation());
  const [saved, setSaved] = useState<DrivePreference>({});
  const layout = saved.layout ?? 'list';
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
  const [naming, setNaming] = useState(false);
  const searchedFrom = useRef<string | undefined>(undefined);
  const picked = useRef<DrivePreference>({});
  const list = useDriveList(adapter, location);
  const uploads = useUploads(adapter, {
    onUploaded: list.reload,
    onNotice: (text) => setNotice({ text, tone: 'default' }),
  });

  const view = location.view;
  const inTrash = view === 'trash';
  const canWrite = !view && !location.q;
  const parent = canWrite ? location.folder : undefined;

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
      ({ user: id }) => setUser(id),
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

    void panel?.open({ kind: entry.kind, id: String(entry.id), label: entry.name });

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
          void panel?.open({ kind: entry.kind, id: String(entry.id), label: entry.name });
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

  const newDocument = () =>
    void run(async () => {
      const { entry } = await adapter.upload(
        new File([''], 'Untitled document.md', { type: 'text/markdown' }),
        parent,
      );

      void panel?.open({ kind: 'file', id: String(entry.id), label: entry.name });
    });

  const crumbs = useMemo(
    () => [
      {
        key: 'root',
        label: viewTitle(view),
        title: viewTitle(view),
        onSelect: () => go({ view, sort: location.sort }),
      },
      ...(canWrite || location.folder
        ? list.breadcrumb.map((crumb) => ({
            key: String(crumb.id),
            label: crumb.name,
            title: crumb.name,
            onSelect: () => go({ folder: String(crumb.id), sort: location.sort }),
          }))
        : []),
    ],
    [canWrite, go, list.breadcrumb, location.folder, location.sort, view],
  );

  return (
    <div className="fb-drive__layout">
      <nav aria-label="Drive" className="fb-drive__nav">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className="fb-drive__new" disabled={!canWrite && !!view}>
              <PlusSignIcon aria-hidden />
              New
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => uploads.pick(parent, false)}>
              Upload files
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => uploads.pick(parent, true)}>
              Upload folder
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNaming(true)}>New folder</DropdownMenuItem>
            <DropdownMenuItem onSelect={newDocument}>New document</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ul className="fb-drive__views">
          {VIEWS.map(({ view: target, label, icon: Icon }) => (
            <li key={label}>
              <button
                aria-current={view === target && !location.q ? 'page' : undefined}
                className="fb-drive__view fb-slide-right-1"
                onClick={() => go({ view: target, sort: location.sort })}
                type="button"
              >
                <Icon aria-hidden />
                <span>{label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section className="fb-drive__main">
        <header className="fb-drive__header">
          <Breadcrumb
            className="fb-drive__crumbs"
            items={location.q ? [{ key: 'q', label: `Results for “${location.q}”` }] : crumbs}
          />
          <div className="fb-drive__tools">
            <SearchInput
              aria-label="Search Drive"
              className="fb-drive__search"
              onChange={(q) => {
                if (q && !location.q) searchedFrom.current = location.folder;

                const folder = q ? undefined : (location.folder ?? searchedFrom.current);

                if (!q) searchedFrom.current = undefined;

                go(
                  { ...location, q: q || undefined, folder },
                  { replace: Boolean(location.q) && Boolean(q) },
                );
              }}
              placeholder="Search Drive"
              value={location.q ?? ''}
            />
            <Select
              onValueChange={(sort) => go({ ...location, sort: sort as DriveLocation['sort'] })}
              value={location.sort ?? 'name'}
            >
              <SelectTrigger aria-label="Sort" className="fb-drive__sort">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="-name">Name Z–A</SelectItem>
                <SelectItem value="-updatedAt">Newest</SelectItem>
                <SelectItem value="updatedAt">Oldest</SelectItem>
              </SelectContent>
            </Select>
            <Button
              aria-label={layout === 'list' ? 'Show as grid' : 'Show as list'}
              onClick={() => {
                remember({ layout: layout === 'list' ? 'grid' : 'list' });
              }}
              size="icon"
              variant="ghost"
            >
              {layout === 'list' ? <DashboardIcon aria-hidden /> : <ListIcon aria-hidden />}
            </Button>
          </div>
        </header>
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

                  if (undo) void run(undo, 'Restored.');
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
          label={`Drop files to upload to ${crumbs.at(-1)?.title ?? 'My Drive'}`}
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
                  : canWrite
                    ? 'Drop files here, or use New.'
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
                  : (items, to) =>
                      void run(() => adapter.move(items, String(to.id)), `Moved to “${to.name}”.`)
              }
              onOpen={open}
              onRename={(entry, name) => void run(() => adapter.rename(toItem(entry), name))}
              onRenaming={setRenaming}
              onSelect={setSelected}
              onTrash={inTrash ? () => undefined : trash}
              renaming={renaming}
              selected={selected}
              showLocation={view === 'recent' || view === 'starred'}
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
        onPick={async (to) => {
          const items = moving ?? [];

          setMoving(undefined);
          await run(() => adapter.move(items, to), 'Moved.');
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
 * Drive's page: + New, My Drive, Shared with me, Recent, Starred and Trash, a breadcrumb, list or
 * grid, sort, multi-select, drag to upload and to move, and a side panel with the file's preview,
 * details and sharing. It talks to the server only through `adapter`, so it runs in any React app.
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
