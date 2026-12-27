import { act, render } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PreloadDocPreferences } from '../../../../../packages/ui/src/admin/elements/PreloadDocPreferences/index.client';

const doc = vi.hoisted(() => ({
  current: {} as { collectionSlug?: string; id?: number | string },
}));

vi.mock('@payloadcms/ui', async (importActual) => ({
  ...(await importActual<Record<string, unknown>>()),
  useDocumentInfo: () => doc.current,
}));

const { ConfigProvider, PreferencesProvider, usePreferences } = await import('@payloadcms/ui');

let preferences: ReturnType<typeof usePreferences>;

function Capture(): ReactNode {
  preferences = usePreferences();

  return null;
}

const tree = () => (
  <ConfigProvider config={{ collections: [], globals: [], routes: { api: '/api' } } as never}>
    <PreferencesProvider>
      <Capture />
      <PreloadDocPreferences />
    </PreferencesProvider>
  </ConfigProvider>
);

const show = async () => {
  const view = render(tree());

  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
  });

  return view;
};

const read = async (key: string) => {
  let answer: unknown = 'never answered';

  void preferences.getPreference(key).then((value) => {
    answer = value;
  });

  await vi.advanceTimersByTimeAsync(60_000);

  return answer;
};

const offline = () => Promise.reject(new TypeError('Failed to fetch'));

describe('PreloadDocPreferences', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetch);
    fetch.mockReset();
    doc.current = { collectionSlug: 'tasks', id: 2 };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('answers the first edit from the preloaded preferences when the connection is gone', async () => {
    const value = { fields: { notes: { collapsed: ['1'] } } };

    fetch.mockResolvedValue(Response.json({ value }));
    await show();
    fetch.mockImplementation(offline);

    expect(await read('collection-tasks-2')).toEqual(value);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('answers without preferences when loading them failed', async () => {
    fetch.mockImplementation(offline);
    await show();

    expect(await read('collection-tasks-2')).toBeNull();
  });

  it('loads the next record when the page moves to it', async () => {
    fetch.mockImplementation(() => Promise.resolve(Response.json({ value: { fields: {} } })));

    const view = await show();

    doc.current = { collectionSlug: 'tasks', id: 'a b' };
    view.rerender(tree());
    await vi.advanceTimersByTimeAsync(10);

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/payload-preferences/collection-tasks-2',
      '/api/payload-preferences/collection-tasks-a b',
    ]);
  });

  it('asks for nothing on a create page', async () => {
    doc.current = { collectionSlug: 'tasks' };
    await show();

    expect(fetch).not.toHaveBeenCalled();
  });
});
