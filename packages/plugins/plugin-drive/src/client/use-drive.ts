'use client';

import type { UploadProgressItem } from '@frogbotai/ui';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  DriveBrowseResult,
  DriveEntry,
  DriveItem,
  DriveTypeFilter,
  DriveView,
} from '../types.js';
import type { DriveAdapter, DriveLocation } from './adapter.js';
import { itemKey } from './format.js';

const VIEWS = new Set<string>(['all', 'yours', 'shared', 'recent', 'starred', 'trash']);

const SORTS = new Set<string>(['name', '-name', 'updatedAt', '-updatedAt']);

function readType(value: string | null): DriveTypeFilter | undefined {
  if (!value || value === 'all') return undefined;

  if (value === 'file' || value === 'image' || value === 'pdf' || value === 'artifact') {
    return value;
  }

  if (/^artifact:[a-z0-9][a-z0-9_-]{0,63}$/i.test(value)) {
    return value as DriveTypeFilter;
  }

  return undefined;
}

/** The Drive page's place, read from `?folder=`, `?view=`, `?type=`, `?q=` and `?sort=`. */
export function readLocation(
  params: URLSearchParams | undefined = typeof window === 'undefined'
    ? undefined
    : new URL(window.location.href).searchParams,
): DriveLocation {
  if (!params) return {};

  const view = params.get('view') ?? '';
  const sort = params.get('sort') ?? '';
  const type = readType(params.get('type'));

  return {
    ...(params.get('folder') ? { folder: params.get('folder') ?? undefined } : {}),
    ...(VIEWS.has(view) ? { view: view as DriveView } : {}),
    ...(type ? { type } : {}),
    ...(params.get('q') ? { q: params.get('q') ?? undefined } : {}),
    ...(SORTS.has(sort) ? { sort: sort as DriveLocation['sort'] } : {}),
  };
}

/** Writes the page's place to the URL as a new history entry, keeping other params. */
export function writeLocation(location: DriveLocation, { replace = false } = {}): void {
  const url = new URL(window.location.href);

  for (const key of ['folder', 'view', 'type', 'q', 'sort'] as const) {
    url.searchParams.delete(key);
  }

  for (const [key, value] of Object.entries(location)) {
    if (!value || (value === 'all' && (key === 'type' || key === 'view'))) continue;

    url.searchParams.set(key, String(value));
  }

  const next = `${url.pathname}${url.search}${url.hash}`;

  if (replace) window.history.replaceState(window.history.state, '', next);
  else window.history.pushState(window.history.state, '', next);
}

/** The listing at `location`, a page at a time, reloaded when it changes. */
export function useDriveList(adapter: DriveAdapter, location: DriveLocation) {
  const [state, setState] = useState<{
    key: string;
    result?: DriveBrowseResult;
    items: DriveEntry[];
    error?: string;
  }>({ key: '', items: [] });

  const [version, setVersion] = useState(0);
  const key = JSON.stringify(location);

  useEffect(() => {
    const controller = new AbortController();
    const { folder, q, sort, type, view } = JSON.parse(key) as DriveLocation;
    const timer = setTimeout(
      () => {
        adapter.browse({ folder, q, sort, type, view }, controller.signal).then(
          (result) => {
            if (!controller.signal.aborted) setState({ key, result, items: result.items });
          },
          (failed: unknown) => {
            if (!controller.signal.aborted) {
              setState({
                key,
                items: [],
                error: failed instanceof Error ? failed.message : 'Drive could not be loaded.',
              });
            }
          },
        );
      },
      q ? 200 : 0,
    );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [adapter, key, version]);

  const current = state.key === key ? state : undefined;

  const more = useCallback(() => {
    const cursor = current?.result?.nextCursor;

    if (!cursor) return;

    const { folder, q, sort, type, view } = JSON.parse(key) as DriveLocation;

    void adapter
      .browse({ folder, q, sort, type, view, cursor })
      .then((result) =>
        setState((previous) =>
          previous.key === key
            ? { key, result, items: [...previous.items, ...result.items] }
            : previous,
        ),
      );
  }, [adapter, current?.result?.nextCursor, key]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const onAccess = useCallback((item: DriveItem, canEdit: boolean) => {
    setState((previous) => {
      const match = previous.items.find((row) => itemKey(row) === itemKey(item));

      if (!match || match.canEdit !== undefined) return previous;

      return {
        ...previous,
        items: previous.items.map((row) => (row === match ? { ...row, canEdit } : row)),
      };
    });
  }, []);

  return {
    loaded: current !== undefined,
    items: current?.items ?? [],
    breadcrumb:
      state.result?.breadcrumb.at(-1)?.id != null &&
      String(state.result.breadcrumb.at(-1)?.id) === location.folder
        ? state.result.breadcrumb
        : [],
    nextCursor: current?.result?.nextCursor ?? null,
    error: current?.error,
    more,
    onAccess,
    reload,
  };
}

type Upload = UploadProgressItem;

type Placed = { file: File; path: string[] };

function placed(files: readonly File[]): Placed[] {
  return files.map((file) => {
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
    const parts = relative.split('/').filter(Boolean);

    return { file, path: parts.slice(0, -1) };
  });
}

/**
 * Uploads with progress: files, or a folder with its subfolders created first. `pick` opens the
 * browser's file chooser, `start` uploads files already in hand, such as dropped ones.
 */
export function useUploads(
  adapter: DriveAdapter,
  { onNotice, onUploaded }: { onNotice: (text: string) => void; onUploaded: () => void },
) {
  const [items, setItems] = useState<Upload[]>([]);
  const counter = useRef(0);

  const patch = useCallback((key: string, change: Partial<Upload>) => {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...change } : item)),
    );
  }, []);

  const start = useCallback(
    (files: readonly File[], parent: string | undefined) => {
      const jobs = placed(files).map((entry) => ({
        ...entry,
        key: `upload-${(counter.current += 1)}`,
      }));

      setItems((current) => [
        ...current,
        ...jobs.map(({ file, key }) => ({
          key,
          name: file.name,
          loaded: 0,
          total: file.size,
          status: 'uploading' as const,
        })),
      ]);

      void (async () => {
        const folders = new Map<string, string | undefined>([['', parent]]);

        const folderFor = async (path: string[]): Promise<string | undefined> => {
          let at = '';
          let id = parent;

          for (const name of path) {
            const next = at ? `${at}/${name}` : name;

            if (!folders.has(next)) {
              folders.set(next, String((await adapter.createFolder(name, id)).id));
            }

            at = next;
            id = folders.get(next);
          }

          return id;
        };

        for (const { file, key, path } of jobs) {
          try {
            const target = await folderFor(path);
            const { duplicateOf } = await adapter.upload(file, target, (loaded, total) =>
              patch(key, { loaded, total }),
            );

            patch(key, { status: 'done', loaded: file.size });

            if (duplicateOf) {
              onNotice(
                `“${file.name}” is the same file as “${duplicateOf.filename}”, already in Drive.`,
              );
            }
          } catch (failed) {
            patch(key, {
              status: 'failed',
              error: failed instanceof Error ? failed.message : 'Upload failed.',
            });
          }
        }

        onUploaded();
      })();
    },
    [adapter, onNotice, onUploaded, patch],
  );

  const pick = useCallback(
    (parent: string | undefined, directory: boolean) => {
      const input = document.createElement('input');

      input.type = 'file';
      input.multiple = true;

      if (directory) input.setAttribute('webkitdirectory', '');

      input.addEventListener('change', () => {
        const files = Array.from(input.files ?? []);

        if (files.length > 0) start(files, parent);
      });

      input.click();
    },
    [start],
  );

  const clear = useCallback(
    () => setItems((current) => current.filter(({ status }) => status === 'uploading')),
    [],
  );

  return { items, start, pick, clear };
}
