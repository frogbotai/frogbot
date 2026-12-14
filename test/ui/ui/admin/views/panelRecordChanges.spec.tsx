import { act, render } from '@testing-library/react';
import type { FormState } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RecordChangesEvent } from '../../../../../packages/ui/src/admin/views/records/useRecordChanges.js';

const mocks = vi.hoisted(() => ({
  data: { id: 7, title: 'Home', updatedAt: '2026-12-14T08:00:00.000Z' } as Record<string, unknown>,
  dispatchFields: vi.fn(),
  fields: {} as FormState,
  closeModal: vi.fn(),
  getFormState: vi.fn(),
  isStale: false,
  modalOpen: false,
  onChange: undefined as ((event: RecordChangesEvent) => void) | undefined,
  processing: false,
  reportUpdate: vi.fn(),
  setData: vi.fn(),
  setIsStale: vi.fn(),
  subscribed: [] as string[],
}));

vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useDocumentEvents: () => ({ reportUpdate: mocks.reportUpdate }),
  useDocumentInfo: () => ({
    collectionSlug: 'pages',
    data: mocks.data,
    docConfig: { slug: 'pages', versions: { drafts: true } },
    docPermissions: undefined,
    id: 7,
    isStale: mocks.isStale,
    setData: mocks.setData,
    setIsStale: mocks.setIsStale,
  }),
  useForm: () => ({ dispatchFields: mocks.dispatchFields, getFields: () => mocks.fields }),
  useFormProcessing: () => mocks.processing,
  useLocale: () => null,
  useModal: () => ({ closeModal: mocks.closeModal, isModalOpen: () => mocks.modalOpen }),
  useServerFunctions: () => ({ getFormState: mocks.getFormState }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/records/useRecordChanges.js', () => ({
  useRecordChanges: ({
    collections,
    onChange,
  }: {
    collections: string[];
    onChange: (event: RecordChangesEvent) => void;
  }) => {
    mocks.subscribed = collections;
    mocks.onChange = onChange;
  },
}));

const { keepTyping, PanelRecordChanges, savedElsewhere } =
  await import('../../../../../packages/ui/src/admin/views/panel/PanelRecordChanges.client.js');

const saved = { id: 7, slug: 'theirs', title: 'Theirs', updatedAt: '2026-12-14T09:00:00.000Z' };

const incoming: FormState = {
  slug: { initialValue: 'theirs', value: 'theirs' },
  title: { initialValue: 'Theirs', value: 'Theirs' },
};

const change = (updatedAt: string, operation: 'delete' | 'update' = 'update') => ({
  changes: [{ collection: 'pages', id: 7, operation, updatedAt }],
  resync: false,
});

const reply = (doc: Record<string, unknown>) =>
  Promise.resolve({ json: () => Promise.resolve({ docs: [doc] }), ok: true } as Response);

async function hear(event: RecordChangesEvent) {
  await act(async () => {
    mocks.onChange?.(event);

    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  });
}

describe('keepTyping', () => {
  it('keeps every field with unsaved typing and takes the rest', () => {
    const current: FormState = {
      slug: { initialValue: 'home', value: 'home' },
      title: { initialValue: 'Home', value: 'Mine' },
    };

    expect(keepTyping(current, incoming)).toEqual({ slug: incoming.slug });
  });

  it('keeps a whole array when a field inside one of its rows was edited', () => {
    const current: FormState = {
      items: { initialValue: 1, rows: [{ id: 'a' }], value: 1 },
      'items.0.text': { initialValue: 'one', value: 'typed' },
      title: { initialValue: 'Home', value: 'Home' },
    };

    const server: FormState = {
      items: { initialValue: 2, rows: [{ id: 'a' }, { id: 'b' }], value: 2 },
      'items.0.text': { initialValue: 'uno', value: 'uno' },
      'items.1.text': { initialValue: 'dos', value: 'dos' },
      title: { initialValue: 'Theirs', value: 'Theirs' },
    };

    expect(keepTyping(current, server)).toEqual({ title: server.title });
  });

  it('keeps an array whose rows were reordered, added or removed since the record loaded', () => {
    const current: FormState = {
      items: { initialValue: 2, rows: [{ id: 'b' }, { id: 'a' }], value: 2 },
      'items.0.text': { initialValue: 'two', value: 'two' },
      'items.1.text': { initialValue: 'one', value: 'one' },
      title: { initialValue: 'Home', value: 'Home' },
    };

    const server: FormState = {
      items: { initialValue: 2, rows: [{ id: 'a' }, { id: 'b' }], value: 2 },
      'items.0.text': { initialValue: 'uno', value: 'uno' },
      'items.1.text': { initialValue: 'dos', value: 'dos' },
      title: { initialValue: 'Theirs', value: 'Theirs' },
    };

    const loaded = { items: [{ id: 'a' }, { id: 'b' }], title: 'Home' };

    expect(Object.keys(keepTyping(current, server, loaded))).toEqual(['title']);
    expect(
      Object.keys(keepTyping(current, server, { ...loaded, items: [{ id: 'b' }, { id: 'a' }] })),
    ).toEqual(['items', 'items.0.text', 'items.1.text', 'title']);
  });

  it('keeps a group field edited on its own without holding its siblings', () => {
    const current: FormState = {
      'hero.heading': { initialValue: 'Hi', value: 'Hello' },
      'hero.text': { initialValue: 'a', value: 'a' },
    };

    const server: FormState = {
      'hero.heading': { initialValue: 'Hey', value: 'Hey' },
      'hero.text': { initialValue: 'b', value: 'b' },
    };

    expect(keepTyping(current, server)).toEqual({ 'hero.text': server['hero.text'] });
  });
});

describe('PanelRecordChanges', () => {
  beforeEach(() => {
    mocks.fields = {
      slug: { initialValue: 'home', value: 'home' },
      title: { initialValue: 'Home', value: 'Mine' },
    };

    mocks.processing = false;
    mocks.isStale = false;
    mocks.modalOpen = false;
    mocks.getFormState.mockResolvedValue({ state: incoming });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => reply(saved)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('loads a save from elsewhere into the form, keeping unsaved typing', async () => {
    render(<PanelRecordChanges />);

    expect(mocks.subscribed).toEqual(['pages']);

    await hear(change(saved.updatedAt));

    expect(fetch).toHaveBeenCalledWith(
      '/api/pages?depth=0&limit=1&where%5Bid%5D%5Bequals%5D=7&draft=true',
      expect.anything(),
    );
    expect(mocks.getFormState).toHaveBeenCalledWith(
      expect.objectContaining({ id: '7', collectionSlug: 'pages', data: saved }),
    );
    expect(mocks.dispatchFields).toHaveBeenCalledWith({
      type: 'MERGE_SERVER_STATE',
      acceptValues: true,
      serverState: { slug: incoming.slug },
    });
    expect(mocks.setData).toHaveBeenCalledWith(saved);
    expect(savedElsewhere.has(saved)).toBe(true);
    expect(mocks.reportUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: '7', entitySlug: 'pages', operation: 'update' }),
    );
  });

  it('skips a change the panel already holds, such as its own save', async () => {
    render(<PanelRecordChanges />);

    await hear(change(String(mocks.data.updatedAt)));

    expect(fetch).not.toHaveBeenCalled();
  });

  it('skips deletes and other records', async () => {
    render(<PanelRecordChanges />);

    await hear(change(saved.updatedAt, 'delete'));

    await hear({
      changes: [{ collection: 'pages', id: 8, operation: 'update', updatedAt: saved.updatedAt }],
      resync: false,
    });

    expect(fetch).not.toHaveBeenCalled();
  });

  it('drops a load that lands while the panel is saving', async () => {
    mocks.processing = true;
    render(<PanelRecordChanges />);

    await hear(change(saved.updatedAt));

    expect(fetch).toHaveBeenCalled();
    expect(mocks.dispatchFields).not.toHaveBeenCalled();
    expect(mocks.setData).not.toHaveBeenCalled();
  });

  it('reloads after a resync, and only applies a record newer than the one held', async () => {
    render(<PanelRecordChanges />);

    await hear({ changes: [], resync: true });

    expect(mocks.dispatchFields).toHaveBeenCalledTimes(1);

    vi.mocked(fetch).mockReturnValueOnce(reply({ ...saved, updatedAt: mocks.data.updatedAt }));
    await hear({ changes: [], resync: true });

    expect(mocks.dispatchFields).toHaveBeenCalledTimes(1);
  });

  it("turns Payload's stale-data check into a load, with no dialog", async () => {
    mocks.isStale = true;
    mocks.modalOpen = true;

    await act(async () => {
      render(<PanelRecordChanges />);

      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    });

    expect(mocks.setIsStale).toHaveBeenCalledWith(false);
    expect(mocks.dispatchFields).toHaveBeenCalledTimes(1);
    expect(mocks.closeModal).not.toHaveBeenCalled();

    mocks.isStale = false;
    render(<PanelRecordChanges />);

    expect(mocks.closeModal).toHaveBeenCalledWith('document-stale-data');
  });
});
