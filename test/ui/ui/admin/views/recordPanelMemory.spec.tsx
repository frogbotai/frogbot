import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Permissions = { collections: Record<string, { read: boolean }> };

const mocks = vi.hoisted(() => ({
  permissions: undefined as Permissions | undefined,
  pushed: [] as string[],
}));

const entity = (slug: string) => ({
  admin: { custom: { frogbot: { panel: { width: 560 } } } },
  fields: [],
  labels: { singular: slug },
  slug,
});

const config = {
  collections: [{ slug: 'tasks' }, { slug: 'projects' }],
  routes: { admin: '/admin', api: '/api' },
};

const getEntityConfig = ({ collectionSlug }: { collectionSlug: string }) => entity(collectionSlug);
const router = { push: (url: string) => mocks.pushed.push(url) };
const search = new URLSearchParams();
const t = (key: string) => key;
const modal = { closeModal: () => undefined, modalState: {}, openModal: () => undefined };

vi.mock('@payloadcms/ui', () => ({
  ConfirmationModal: () => null,
  toast: { error: () => undefined },
  useAuth: () => ({ permissions: mocks.permissions }),
  useConfig: () => ({ config, getEntityConfig }),
  useModal: () => modal,
  useRouter: () => router,
  useSearchParams: () => search,
  useTranslation: () => ({ i18n: { language: 'en', t }, t }),
}));

const { RecordPanelProvider } =
  await import('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js');

const { useRecordPanel } =
  await import('../../../../../packages/ui/src/admin/views/panel/recordPanelContext.client.js');

let panel: ReturnType<typeof useRecordPanel>;

function Capture() {
  panel = useRecordPanel();

  return null;
}

const tree = () => (
  <RecordPanelProvider collectionSlug="tasks">
    <Capture />
  </RecordPanelProvider>
);

const permit = (read: boolean): Permissions => ({
  collections: { projects: { read }, tasks: { read: true } },
});

setFlagsFromString('--expose-gc');

const collectGarbage = runInNewContext('gc') as () => void;

beforeEach(() => {
  window.history.replaceState(null, '', '/admin/collections/tasks');
  mocks.permissions = permit(true);
  mocks.pushed = [];
});

describe('RecordPanelProvider across refreshes', () => {
  it('lets go of the permissions earlier refreshes brought', async () => {
    const { rerender } = render(tree());
    const seen: WeakRef<Permissions>[] = [];

    for (let round = 0; round < 20; round++) {
      act(() => panel.open(round));
      act(() => panel.reset());

      const next = permit(true);

      seen.push(new WeakRef(next));
      mocks.permissions = next;
      rerender(tree());
    }

    await vi.waitFor(() => {
      collectGarbage();

      expect(seen.filter((ref) => ref.deref()).length).toBeLessThan(6);
    });
  });

  it('follows a permission change while a record is open', () => {
    const { rerender } = render(tree());

    act(() => panel.open(1));
    act(() => panel.open(7, { collection: 'projects' }));

    expect(panel.state).toMatchObject({ collection: 'projects', id: '7', mode: 'edit' });

    act(() => panel.open(1));

    mocks.permissions = permit(false);
    rerender(tree());

    act(() => panel.open(8, { collection: 'projects' }));
    act(() => panel.create({}, { collection: 'projects' }));

    expect(panel.state).toMatchObject({ collection: 'tasks', id: '1', mode: 'edit' });

    expect(mocks.pushed).toEqual([
      '/admin/collections/projects/8',
      '/admin/collections/projects/create',
    ]);

    mocks.permissions = permit(true);
    rerender(tree());

    act(() => panel.open(9, { collection: 'projects' }));

    expect(panel.state).toMatchObject({ collection: 'projects', id: '9', mode: 'edit' });
  });
});
