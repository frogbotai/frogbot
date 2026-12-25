import { vi } from 'vitest';

import type { DriveAdapter } from '../../../packages/plugins/plugin-drive/src/client/adapter.js';
import type {
  DriveBrowseResult,
  DriveEntry,
} from '../../../packages/plugins/plugin-drive/src/types.js';

if (!('PointerEvent' in window)) {
  Object.defineProperty(window, 'PointerEvent', { value: MouseEvent });
}

if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    value: () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

export const now = '2026-12-04T10:00:00.000Z';

export function entry(
  kind: DriveEntry['kind'],
  id: number,
  name: string,
  extra: Partial<DriveEntry> = {},
): DriveEntry {
  return { kind, id, name, updatedAt: now, owner: 1, parent: null, starred: false, ...extra };
}

export function fakeAdapter(listings: Record<string, DriveBrowseResult>) {
  const listing = (key: string): DriveBrowseResult =>
    listings[key] ?? { breadcrumb: [], items: [], nextCursor: null };

  const done = () => Promise.resolve();

  return {
    config: vi.fn<DriveAdapter['config']>(() =>
      Promise.resolve({
        filesSlug: 'files',
        foldersSlug: 'folders',
        folderField: '_h_folders',
        usersSlug: 'users',
        user: 1,
      }),
    ),
    browse: vi.fn(
      ({
        folder,
        view,
        type,
        q,
      }: {
        folder?: string;
        view?: string;
        type?: string;
        q?: string;
      }) => {
        if (q) return Promise.resolve(listing(`q:${q}`));

        if (type && type !== 'all') return Promise.resolve(listing(`type:${type}`));

        if (view && view !== 'all') return Promise.resolve(listing(`view:${view}`));

        return Promise.resolve(listing(`folder:${folder ?? ''}`));
      },
    ),
    details: vi.fn<DriveAdapter['details']>((item) =>
      Promise.resolve({
        ...entry(item.kind, Number(item.id), 'report.txt', { mimeType: 'text/plain', filesize: 5 }),
        sharing: { viewers: [], editors: [], everyone: null },
      }),
    ),
    download: vi.fn(() => Promise.resolve(new Blob(['hello'], { type: 'text/plain' }))),
    createFolder: vi.fn((name: string) => Promise.resolve(entry('folder', 99, name))),
    createArtifact: vi.fn(({ kind, title }: { kind: string; title?: string }) =>
      Promise.resolve(
        entry('artifact', 201, title ?? `Untitled ${kind}`, {
          artifactKind: kind,
          preview: kind === 'slides' ? { kind: 'slides', slideCount: 1 } : { kind: 'document' },
        }),
      ),
    ),
    saveArtifact: vi.fn(
      (_id: string | number, { content, revision }: { content: unknown; revision: number }) =>
        Promise.resolve({ content, revision: revision + 1 }),
    ),
    upload: vi.fn((file: File) => Promise.resolve({ entry: entry('file', 100, file.name) })),
    rename: vi.fn(done),
    move: vi.fn(done),
    movePreview: vi.fn(() =>
      Promise.resolve({ gains: [], loses: [], everyone: { before: null, after: null } }),
    ),
    trash: vi.fn(done),
    remove: vi.fn(done),
    restore: vi.fn(done),
    share: vi.fn<DriveAdapter['share']>((_item, sharing) => Promise.resolve(sharing)),
    mark: vi.fn(done),
    people: vi.fn<DriveAdapter['people']>(() => Promise.resolve([])),
  } satisfies DriveAdapter;
}
