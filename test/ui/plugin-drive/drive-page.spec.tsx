import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createRestDriveAdapter,
  type DriveAdapter,
} from '../../../packages/plugins/plugin-drive/src/client/adapter.js';
import { DrivePage } from '../../../packages/plugins/plugin-drive/src/client/DrivePage.js';
import { DRAG_TYPE } from '../../../packages/plugins/plugin-drive/src/client/format.js';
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

const now = '2026-12-04T10:00:00.000Z';

function entry(
  kind: DriveEntry['kind'],
  id: number,
  name: string,
  extra: Partial<DriveEntry> = {},
): DriveEntry {
  return { kind, id, name, updatedAt: now, owner: 1, parent: null, starred: false, ...extra };
}

function fakeAdapter(listings: Record<string, DriveBrowseResult>) {
  const listing = (key: string): DriveBrowseResult =>
    listings[key] ?? { breadcrumb: [], items: [], nextCursor: null };

  const done = () => Promise.resolve();

  return {
    config: vi.fn(() =>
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
    details: vi.fn((item: { kind: 'file' | 'folder' | 'artifact'; id: string | number }) =>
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
    share: vi.fn(() => Promise.resolve({ viewers: [], editors: [], everyone: null })),
    mark: vi.fn(done),
    people: vi.fn(() => Promise.resolve([])),
  } satisfies DriveAdapter;
}

const root: DriveBrowseResult = {
  breadcrumb: [],
  items: [
    entry('folder', 7, 'Plans'),
    entry('file', 12, 'report.txt', { mimeType: 'text/plain', filesize: 5 }),
  ],
  nextCursor: null,
};

describe('DrivePage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/drive');
    window.localStorage.clear();
  });

  it('lists My Drive and opens a file in the panel with its preview', async () => {
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);

    const row = await screen.findByText('report.txt');

    fireEvent.click(row);

    const panel = await screen
      .findByRole('complementary', { name: 'Drive panel' })
      .catch(() => screen.findByLabelText('Drive panel'));

    await waitFor(() =>
      expect(adapter.details).toHaveBeenCalledWith({ kind: 'file', id: '12' }, expect.anything()),
    );

    await within(panel).findByText('hello');

    expect(adapter.download).toHaveBeenCalledTimes(1);
    expect(within(panel).getAllByText('report.txt').length).toBeGreaterThan(0);
    expect(adapter.mark).toHaveBeenCalledWith({ kind: 'file', id: 12 }, { opened: true });
    expect(new URL(window.location.href).searchParams.get('panel')).toBe('file:12');
  });

  it('opens a folder in the page with its breadcrumb', async () => {
    const adapter = fakeAdapter({
      'folder:': root,
      'folder:7': {
        breadcrumb: [{ id: 7, name: 'Plans' }],
        items: [entry('file', 13, 'inside.txt')],
        nextCursor: null,
      },
    });

    render(<DrivePage adapter={adapter} />);
    fireEvent.click(await screen.findByText('Plans'));

    expect(await screen.findByText('inside.txt')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('folder')).toBe('7');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toContain('Plans');
  });

  it('uploads dropped files into the folder shown, with progress', async () => {
    const adapter = fakeAdapter({
      'folder:7': {
        breadcrumb: [{ id: 7, name: 'Plans' }],
        items: [entry('file', 13, 'inside.txt')],
        nextCursor: null,
      },
    });

    window.history.replaceState(null, '', '/admin/drive?folder=7');
    render(<DrivePage adapter={adapter} />);
    await screen.findByText('inside.txt');

    const file = new File(['abc'], 'dropped.txt', { type: 'text/plain' });
    const zone = screen.getByText('inside.txt').closest('.fb-dropzone') as HTMLElement;

    fireEvent.dragEnter(zone, { dataTransfer: { types: ['Files'], files: [file] } });
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [file] } });

    await waitFor(() =>
      expect(adapter.upload).toHaveBeenCalledWith(file, '7', expect.any(Function)),
    );

    expect(await screen.findByText(/upload complete/)).toBeTruthy();
  });

  it('moves a row dragged onto a folder', async () => {
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);

    const file = (await screen.findByText('report.txt')).closest('[role="row"]') as HTMLElement;
    const folder = screen.getByText('Plans').closest('[role="row"]') as HTMLElement;

    const data = new Map<string, string>();
    const dataTransfer = {
      types: [DRAG_TYPE],
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: 'move',
      dropEffect: 'move',
    };

    fireEvent.dragStart(file, { dataTransfer });
    fireEvent.dragOver(folder, { dataTransfer });
    fireEvent.drop(folder, { dataTransfer });

    await waitFor(() => expect(adapter.move).toHaveBeenCalledWith([{ kind: 'file', id: 12 }], '7'));
  });

  it('trashes the selection with Delete and restores a folder from the trash', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({
      'folder:': root,
      'view:trash': {
        breadcrumb: [],
        items: [entry('folder', 7, 'Plans', { deletedAt: now })],
        nextCursor: null,
      },
    });

    render(<DrivePage adapter={adapter} />);
    await screen.findByText('Plans');

    await user.click(screen.getByLabelText('Select Plans'));
    fireEvent.keyDown(screen.getByRole('grid', { name: 'Files' }), { key: 'Delete' });

    await waitFor(() => expect(adapter.trash).toHaveBeenCalledWith([{ kind: 'folder', id: 7 }]));

    await user.click(screen.getByRole('button', { name: 'Trash' }));
    await screen.findByText('Plans');
    await user.click(screen.getByLabelText('Select Plans'));
    await user.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(adapter.restore).toHaveBeenCalledWith([{ kind: 'folder', id: 7 }]));
  });

  it('trashes with Cmd+Backspace but not Backspace alone', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);
    await screen.findByText('Plans');
    await user.click(screen.getByLabelText('Select Plans'));

    const grid = screen.getByRole('grid', { name: 'Files' });

    fireEvent.keyDown(grid, { key: 'Backspace' });

    expect(adapter.trash).not.toHaveBeenCalled();

    fireEvent.keyDown(grid, { key: 'Backspace', metaKey: true });
    await waitFor(() => expect(adapter.trash).toHaveBeenCalledWith([{ kind: 'folder', id: 7 }]));
  });

  it('undoes a trash from its notice', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);
    await screen.findByText('Plans');

    await user.click(screen.getByLabelText('Select Plans'));
    fireEvent.keyDown(screen.getByRole('grid', { name: 'Files' }), { key: 'Delete' });

    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(adapter.restore).toHaveBeenCalledWith([{ kind: 'folder', id: 7 }]));
  });

  it('reads a trashed file for the panel', async () => {
    const urls: string[] = [];
    const adapter = createRestDriveAdapter({
      fetch: (input) => {
        urls.push(String(input));

        return Promise.resolve(
          Response.json(
            String(input).endsWith('/drive/config')
              ? { filesSlug: 'files', foldersSlug: 'folders', folderField: '_h_folders' }
              : { id: 12, filename: 'old.txt', url: '/api/files/file/old.txt', deletedAt: now },
          ),
        );
      },
    });

    await adapter.details({ kind: 'file', id: 12 });

    expect(urls.filter((url) => url.includes('/files/12'))).toEqual([
      '/api/files/12?depth=1&trash=true',
    ]);
  });

  it('renames with F2', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);
    await screen.findByText('report.txt');
    await user.click(screen.getByLabelText('Select report.txt'));
    fireEvent.keyDown(screen.getByRole('grid', { name: 'Files' }), { key: 'F2' });

    const input = await screen.findByLabelText('Rename report.txt');

    await user.clear(input);
    await user.type(input, 'final.txt{Enter}');

    await waitFor(() =>
      expect(adapter.rename).toHaveBeenCalledWith({ kind: 'file', id: 12 }, 'final.txt'),
    );

    await act(() => Promise.resolve());
  });

  it('adds one history entry per search, and clearing it returns to the folder searched from', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({
      'folder:7': {
        breadcrumb: [{ id: 7, name: 'Plans' }],
        items: [entry('file', 13, 'inside.txt')],
        nextCursor: null,
      },
      'q:road': { breadcrumb: [], items: [entry('file', 14, 'roadmap.md')], nextCursor: null },
    });

    window.history.replaceState(null, '', '/admin/drive?folder=7');
    render(<DrivePage adapter={adapter} />);
    await screen.findByText('inside.txt');

    const pushes = vi.spyOn(window.history, 'pushState');
    const search = screen.getByLabelText('Search Drive');

    await user.type(search, 'road');

    expect(await screen.findByText('roadmap.md')).toBeTruthy();
    expect(pushes).toHaveBeenCalledTimes(1);
    expect(new URL(window.location.href).searchParams.get('q')).toBe('road');

    await user.clear(search);

    expect(await screen.findByText('inside.txt')).toBeTruthy();
    expect(new URL(window.location.href).searchParams.get('folder')).toBe('7');
    expect(new URL(window.location.href).searchParams.get('q')).toBeNull();

    pushes.mockRestore();
  });

  it("opens Share on the item's Sharing tab, without opening the folder", async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);

    await user.click(await screen.findByRole('button', { name: 'More actions for Plans' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Share' }));

    const panel = await screen.findByRole('complementary', { name: 'Drive panel' });

    expect(
      (await within(panel).findByRole('tab', { name: 'Sharing' })).getAttribute('aria-selected'),
    ).toBe('true');
    expect(new URL(window.location.href).searchParams.get('folder')).toBeNull();
    expect(new URL(window.location.href).searchParams.get('panel')).toBe('folder:7');
    expect(adapter.browse).not.toHaveBeenCalledWith(
      expect.objectContaining({ folder: '7' }),
      expect.anything(),
    );
  });

  it('lists the sharing a file takes from its folders on its Sharing tab', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    adapter.details.mockImplementation((item) =>
      Promise.resolve({
        ...entry(item.kind, Number(item.id), 'report.txt', { mimeType: 'text/plain', parent: 7 }),
        sharing: { viewers: [], editors: [], everyone: null },
        inherited: [
          {
            folder: { id: 7, name: 'Board Materials' },
            sharing: {
              viewers: [],
              editors: [{ id: 2, label: 'Jordan Kim' }],
              everyone: 'view' as const,
            },
          },
        ],
      }),
    );

    render(<DrivePage adapter={adapter} />);

    await user.click(await screen.findByRole('button', { name: 'More actions for report.txt' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Share' }));

    const inherited = await screen.findByRole('region', { name: 'Inherited from Board Materials' });

    expect(within(inherited).getByText('Jordan Kim')).toBeTruthy();
    expect(within(inherited).getByText('Editor')).toBeTruthy();
    expect(within(inherited).getByText('Everyone signed in')).toBeTruthy();
    expect(within(inherited).queryByRole('button')).toBeNull();
  });

  it("reads the sharing of the folders above an item, stopping at one the person can't open", async () => {
    const docs: Record<string, unknown> = {
      '/api/files/12': {
        id: 12,
        filename: 'deck.pptx',
        _h_folders: { id: 3, name: '2025 Archive' },
        sharing: { viewers: [], editors: [], everyone: null },
      },
      '/api/folders/3': { id: 3, name: '2025 Archive', _h_folders: 7 },
      '/api/folders/7': {
        id: 7,
        name: 'Board Materials',
        _h_folders: 1,
        viewers: [{ id: 2, name: 'Jordan Kim' }],
      },
    };

    const adapter = createRestDriveAdapter({
      fetch: (input) => {
        const path = String(input).split('?')[0];

        if (path.endsWith('/drive/config')) {
          return Promise.resolve(
            Response.json({
              filesSlug: 'files',
              foldersSlug: 'folders',
              folderField: '_h_folders',
            }),
          );
        }

        return Promise.resolve(
          path in docs
            ? Response.json(docs[path])
            : Response.json({ errors: [{ message: 'Forbidden' }] }, { status: 403 }),
        );
      },
    });

    const details = await adapter.details({ kind: 'file', id: 12 });

    expect(details.inherited).toEqual([
      {
        folder: { id: 7, name: 'Board Materials' },
        sharing: { viewers: [{ id: 2, label: 'Jordan Kim' }], editors: [], everyone: null },
      },
    ]);
  });

  it('shows an older Office file the server sniffed as application/x-cfb as one, with Download', async () => {
    const adapter = fakeAdapter({
      'folder:': {
        breadcrumb: [],
        items: [
          entry('file', 21, 'old-deck-2003.ppt', { mimeType: 'application/vnd.ms-powerpoint' }),
        ],
        nextCursor: null,
      },
    });

    adapter.details.mockImplementation((item) =>
      Promise.resolve({
        ...entry(item.kind, Number(item.id), 'old-deck-2003.ppt', {
          mimeType: 'application/vnd.ms-powerpoint',
        }),
        sharing: { viewers: [], editors: [], everyone: null },
      }),
    );

    adapter.download.mockImplementation(() =>
      Promise.resolve(new Blob([new Uint8Array(512)], { type: 'application/x-cfb' })),
    );

    render(<DrivePage adapter={adapter} />);
    fireEvent.click(await screen.findByText('old-deck-2003.ppt'));

    const panel = await screen.findByRole('complementary', { name: 'Drive panel' });

    expect(await within(panel).findByText(/This is an older Office format/)).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('says it is loading when a listing or a preview takes a moment', async () => {
    let finish: (result: DriveBrowseResult) => void = () => undefined;
    const adapter = fakeAdapter({});

    adapter.browse.mockImplementationOnce(
      () =>
        new Promise<DriveBrowseResult>((resolve) => {
          finish = resolve;
        }),
    );

    render(<DrivePage adapter={adapter} />);

    expect(await screen.findByText('Loading…')).toBeTruthy();

    act(() => finish(root));

    expect(await screen.findByText('report.txt')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();

    adapter.download.mockImplementationOnce(() => new Promise<Blob>(() => undefined));
    fireEvent.click(screen.getByText('report.txt'));

    expect(await screen.findByText('Loading preview…')).toBeTruthy();
  });

  it('opens in the layout and panel tab the person last picked, and saves each new pick', async () => {
    const user = userEvent.setup();
    const set = vi.fn(() => Promise.resolve());
    const adapter = {
      ...fakeAdapter({ 'folder:': root }),
      preferences: {
        get: vi.fn(() => Promise.resolve({ layout: 'grid', panelTab: 'details' })),
        set,
      },
    } satisfies DriveAdapter;

    render(<DrivePage adapter={adapter} />);

    expect(adapter.preferences.get).toHaveBeenCalledWith('frogbot:drive');
    expect(await screen.findByRole('button', { name: 'Show as list' })).toBeTruthy();
    expect(await screen.findByRole('grid', { name: 'Files' })).toBeTruthy();

    fireEvent.click(await screen.findByText('report.txt'));

    const panel = await screen.findByRole('complementary', { name: 'Drive panel' });

    expect(
      (await within(panel).findByRole('tab', { name: 'Details' })).getAttribute('aria-selected'),
    ).toBe('true');

    await user.click(within(panel).getByRole('tab', { name: 'Sharing' }));

    expect(set).toHaveBeenLastCalledWith('frogbot:drive', { layout: 'grid', panelTab: 'sharing' });

    await user.click(screen.getByRole('button', { name: 'Show as list' }));

    expect(set).toHaveBeenLastCalledWith('frogbot:drive', { layout: 'list', panelTab: 'sharing' });
  });

  it('keeps a pick made before the saved preference loads, without wiping the saved tab', async () => {
    let load: (value: unknown) => void = () => undefined;
    const set = vi.fn((_key: string, _value: unknown) => Promise.resolve());
    const adapter = {
      ...fakeAdapter({ 'folder:': root }),
      preferences: {
        get: vi.fn(
          () =>
            new Promise<unknown>((resolve) => {
              load = resolve;
            }),
        ),
        set,
      },
    } satisfies DriveAdapter;

    render(<DrivePage adapter={adapter} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show as list' }));
    load({ layout: 'grid', panelTab: 'details' });

    await waitFor(() =>
      expect(set).toHaveBeenLastCalledWith('frogbot:drive', {
        layout: 'list',
        panelTab: 'details',
      }),
    );

    expect(screen.getByRole('button', { name: 'Show as grid' })).toBeTruthy();
  });

  it('uses top tabs with no nested Drive sidebar, filters by artifact kind, and renders Slide deck thumbnails', async () => {
    const user = userEvent.setup();
    const slideDeck = entry('artifact', 41, 'Series B Pitch', {
      artifactKind: 'slides',
      preview: {
        kind: 'slides',
        headline: 'Agents that ship inside your workspace',
        slideCount: 12,
        background: '#0f172a',
      },
    });

    const adapter = fakeAdapter({
      'folder:': {
        breadcrumb: [],
        items: [entry('folder', 7, 'Plans'), slideDeck],
        nextCursor: null,
      },
      'type:artifact:slides': {
        breadcrumb: [],
        items: [slideDeck],
        nextCursor: null,
      },
    });

    adapter.config.mockResolvedValue({
      filesSlug: 'files',
      foldersSlug: 'folders',
      folderField: '_h_folders',
      usersSlug: 'users',
      user: 1,
      artifactsSlug: 'frogbot-chat-artifacts',
      artifactKinds: [
        { slug: 'document', label: 'Document', icon: 'note', canCreate: true },
        { slug: 'slides', label: 'Slides', icon: 'dashboard', canCreate: true },
      ],
    });

    const { container } = render(<DrivePage adapter={adapter} />);

    expect(container.querySelector('.fb-drive__nav')).toBeNull();
    expect(await screen.findByText('Series B Pitch')).toBeTruthy();
    expect(screen.getByText('Agents that ship inside your workspace')).toBeTruthy();
    expect(screen.getByText('Slides · 12 slides')).toBeTruthy();
    expect(screen.getByText('Folders')).toBeTruthy();

    await user.click(await screen.findByRole('button', { name: 'Slides' }));

    await waitFor(() =>
      expect(adapter.browse).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'artifact:slides' }),
        expect.anything(),
      ),
    );
  });

  it('creates a standalone slide deck from + New and opens its registered editor component in the panel', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    adapter.config.mockResolvedValue({
      filesSlug: 'files',
      foldersSlug: 'folders',
      folderField: '_h_folders',
      usersSlug: 'users',
      user: 1,
      artifactsSlug: 'frogbot-chat-artifacts',
      artifactKinds: [{ slug: 'slides', label: 'Slides', canCreate: true }],
    });

    adapter.details.mockResolvedValue({
      ...entry('artifact', 201, 'Untitled slides', { artifactKind: 'slides' }),
      sharing: { viewers: [], editors: [], everyone: null },
      artifact: {
        kind: 'slides',
        content: { v: 5, slides: [{ id: 'cover', html: '<section><h1>Hi</h1></section>' }] },
        revision: 1,
        updatedBy: 'person',
        chat: null,
      },
    });

    const FakeSlidesEditor = ({
      artifact,
      setContent,
    }: {
      artifact: { title?: string | null };
      setContent: (next: unknown) => void;
    }) => (
      <div>
        <span>{`Editing ${artifact.title}`}</span>
        <button onClick={() => setContent({ v: 5, slides: [] })} type="button">
          Save deck
        </button>
      </div>
    );

    render(<DrivePage adapter={adapter} artifactKinds={{ slides: FakeSlidesEditor }} />);
    await screen.findByText('report.txt');

    await user.click(screen.getByRole('button', { name: 'New' }));
    await user.click(await screen.findByRole('menuitem', { name: 'New slides' }));

    await waitFor(() =>
      expect(adapter.createArtifact).toHaveBeenCalledWith({ kind: 'slides', folder: null }),
    );

    const panel = await screen.findByRole('complementary', { name: 'Drive panel' });

    expect(await within(panel).findByText('Editing Untitled slides')).toBeTruthy();
  });

  it('offers Undo after dragging an item onto a folder', async () => {
    const user = userEvent.setup();
    const adapter = fakeAdapter({ 'folder:': root });

    render(<DrivePage adapter={adapter} />);

    const file = (await screen.findByText('report.txt')).closest('[role="row"]') as HTMLElement;
    const folder = screen.getByText('Plans').closest('[role="row"]') as HTMLElement;

    const data = new Map<string, string>();
    const dataTransfer = {
      types: [DRAG_TYPE],
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: 'move',
      dropEffect: 'move',
    };

    fireEvent.dragStart(file, { dataTransfer });
    fireEvent.dragOver(folder, { dataTransfer });
    fireEvent.drop(folder, { dataTransfer });

    await waitFor(() => expect(adapter.move).toHaveBeenCalledWith([{ kind: 'file', id: 12 }], '7'));

    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(() =>
      expect(adapter.move).toHaveBeenLastCalledWith([{ kind: 'file', id: 12 }], null),
    );
  });

  it("keeps the REST adapter's preferences in the app's preferences API", async () => {
    const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'POST'
          ? Response.json({ doc: {} })
          : String(input).endsWith('/api/payload-preferences/frogbot%3Adrive')
            ? Response.json({ value: { layout: 'grid' } })
            : Response.json({}, { status: 404 }),
      ),
    );

    const adapter = createRestDriveAdapter({ fetch });

    expect(await adapter.preferences?.get('frogbot:drive')).toEqual({ layout: 'grid' });

    await adapter.preferences?.set('frogbot:drive', { layout: 'list' });

    expect(fetch).toHaveBeenLastCalledWith('/api/payload-preferences/frogbot%3Adrive', {
      body: JSON.stringify({ value: { layout: 'list' } }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    });
  });
});
