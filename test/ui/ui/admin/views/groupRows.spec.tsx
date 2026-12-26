import { act, render, screen } from '@testing-library/react';
import { type ComponentProps, type ReactNode, useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GROUP_NEAR_DELAY,
  GroupRowsProvider,
  useGroupRows,
  useLoadedGroup,
} from '../../../../../packages/ui/src/admin/views/List/GroupRows.client.js';
import {
  type ListGroupsQuery,
  RENDER_LIST_GROUPS,
  type RenderListGroupsArgs,
} from '../../../../../packages/ui/src/admin/views/List/groupRows.js';
import { usePageRefresh } from '../../../../../packages/ui/src/admin/views/records/useLiveRefresh.js';

const serverFunction = vi.hoisted(() => vi.fn<(call: { args: RenderListGroupsArgs }) => unknown>());
const router = vi.hoisted(() => ({ refresh: () => {} }));

vi.mock('@payloadcms/ui', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
  useServerFunctions: () => ({ serverFunction }),
}));

const observers = new Map<Element, (isIntersecting: boolean) => void>();

class Observer {
  constructor(private readonly callback: IntersectionObserverCallback) {}

  observe(element: Element) {
    observers.set(element, (isIntersecting) =>
      this.callback(
        [{ isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      ),
    );
  }

  disconnect() {}
}

const query: ListGroupsQuery = {
  collectionSlug: 'tasks',
  columns: [],
  enableRowSelections: true,
  groupBy: 'project',
  limit: 50,
  where: {},
};

function Group({ id, later }: { id: string; later: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { height, loading, Table } = useLoadedGroup({
    active: later,
    containerRef: ref,
    group: { key: id, label: id, value: id },
    placeholder: true,
  });

  return (
    <div aria-busy={loading} data-height={height} data-testid={id} ref={ref}>
      {Table}
    </div>
  );
}

function List({
  later = ['a', 'b', 'c'],
  render: rendered,
  search = '',
}: {
  later?: string[];
  render: string;
  search?: string;
}) {
  const groups = useGroupRows({
    query: { ...query, where: { title: { like: search } } },
    render: rendered,
    rowProps: { doneIds: ['first'] },
  });

  return (
    <GroupRowsProvider value={groups.context}>
      {['a', 'b', 'c'].map((id) => (
        <Group id={id} key={id} later={later.includes(id)} />
      ))}
      <output>{groups.rowProps.doneIds?.toSorted().join()}</output>
      {groups.failed ? <button onClick={groups.retry}>Retry</button> : null}
    </GroupRowsProvider>
  );
}

function SavingList() {
  const [version, setVersion] = useState(1);
  const [draft, setDraft] = useState(false);
  const refreshPage = usePageRefresh();

  router.refresh = () => setVersion(version + 1);

  return (
    <>
      <List render={String(version)} />
      <button
        onClick={() => {
          setDraft(true);
          void refreshPage().then(() => setDraft(false));
        }}
      >
        Save
      </button>
      {draft ? <p>Draft</p> : null}
    </>
  );
}

const near = (id: string, isNear = true) =>
  act(() => observers.get(screen.getByTestId(id))!(isNear));

const settle = () => act(() => vi.advanceTimersByTimeAsync(GROUP_NEAR_DELAY));

const asked = () =>
  serverFunction.mock.calls.map(([{ args }]) => args.groups.map(({ key }) => key).join());

const Rows = ({ children, ...row }: ComponentProps<'tr'>) => (
  <table>
    <tbody>
      <tr {...row}>
        <td>{children}</td>
      </tr>
    </tbody>
  </table>
);

const answer =
  (version: string, toTable = (text: string): ReactNode => text) =>
  (call: { args: RenderListGroupsArgs }) =>
    Promise.resolve(
      Object.fromEntries(
        call.args.groups.map(({ key }) => [
          key,
          {
            data: { docs: [] },
            rowProps: { doneIds: [`${key}1`] },
            Table: toTable(`${key} ${version}`),
          },
        ]),
      ),
    );

function deferAll() {
  const answers: ((version: string) => void)[] = [];

  serverFunction.mockImplementation(
    (call) =>
      new Promise((resolve) => {
        answers.push((version) => void answer(version)(call).then(resolve));
      }),
  );

  return (index: number, version: string) =>
    act(async () => {
      answers[index](version);
      await vi.advanceTimersByTimeAsync(0);
    });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IntersectionObserver', Observer);
  observers.clear();
  serverFunction.mockReset().mockImplementation(answer('v1'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the rows of groups the page left out', () => {
  it('asks for nothing when the page has every row', async () => {
    render(<List later={[]} render="1" />);
    await settle();

    expect(observers.size).toBe(0);
    expect(serverFunction).not.toHaveBeenCalled();
  });

  it('loads the groups near the screen in one request, and their marks with them', async () => {
    render(<List render="1" />);
    near('a');
    near('b');
    await settle();

    expect(asked()).toEqual(['a,b']);
    expect(serverFunction.mock.calls[0]?.[0]).toMatchObject({
      args: { groupBy: 'project', limit: 50 },
      name: RENDER_LIST_GROUPS,
    });
    expect(screen.getByTestId('a').textContent).toBe('a v1');
    expect(screen.getByTestId('c').textContent).toBe('');
    expect(screen.getByRole('status').textContent).toBe('a1,b1,first');
  });

  it('skips the groups a fast scroll passes', async () => {
    render(<List render="1" />);
    near('a');
    near('a', false);
    near('c');
    await settle();

    expect(asked()).toEqual(['c']);
  });

  it('takes rows that scroll away out of the page, and shows them again without asking', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1840);
    serverFunction.mockImplementation(answer('v1', (text) => <Rows>{text}</Rows>));

    render(<List render="1" />);
    near('a');
    await settle();
    near('a', false);

    expect(screen.getByTestId('a').textContent).toBe('a v1');

    await settle();

    expect(screen.getByTestId('a').textContent).toBe('');
    expect(screen.getByTestId('a').dataset.height).toBe('1840');
    expect(screen.getByRole('status').textContent).toBe('first');

    near('a');
    await settle();

    expect(screen.getByTestId('a').textContent).toBe('a v1');
    expect(asked()).toEqual(['a']);
  });

  it.each([
    ['the focus', { tabIndex: 0 }],
    ['a cell being edited', { 'data-cell-editing': '' }],
    ['the open record', { 'data-selected': '' }],
  ])(
    'keeps rows that scroll away with %s in the page, and loads them after a change',
    async (_, row) => {
      serverFunction.mockImplementation(answer('v1', (text) => <Rows {...row}>{text}</Rows>));

      const { rerender } = render(<List render="1" />);

      near('a');
      await settle();
      act(() => screen.getByRole('row').focus());
      near('a', false);
      await settle();
      rerender(<List render="2" />);
      await settle();

      expect(screen.getByTestId('a').textContent).toBe('a v1');
      expect(asked()).toEqual(['a', 'a']);
    },
  );

  it('asks once when the server fails, then again for each retry', async () => {
    serverFunction.mockRejectedValue(new Error('500'));
    render(<List render="1" />);
    near('a');
    await settle();
    near('b');
    await settle();
    await settle();

    expect(asked()).toEqual(['a', 'b']);

    serverFunction.mockImplementation(answer('v1'));
    act(() => screen.getByRole('button', { name: 'Retry' }).click());
    await settle();

    expect(asked()).toEqual(['a', 'b', 'a,b']);
    expect(screen.getByTestId('b').textContent).toBe('b v1');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('tries again when the network returns, or when the group comes back', async () => {
    serverFunction.mockRejectedValue(new Error('offline'));
    render(<List render="1" />);
    near('a');
    await settle();
    act(() => void window.dispatchEvent(new Event('online')));
    await settle();
    near('a', false);
    await settle();

    expect(screen.queryByRole('button')).toBeNull();

    near('a');
    await settle();

    expect(asked()).toEqual(['a', 'a', 'a']);
  });

  it('reloads the groups near the screen behind their rows after a change, and drops the rest', async () => {
    const { rerender } = render(<List render="1" />);
    near('a');
    near('b');
    await settle();
    near('b', false);

    let finish = () => {};

    serverFunction.mockImplementation(
      (call) =>
        new Promise((resolve) => {
          finish = () => void answer('v2')(call).then(resolve);
        }),
    );

    rerender(<List render="2" />);
    await settle();

    expect(asked()).toEqual(['a,b', 'a']);
    expect(screen.getByTestId('a').textContent).toBe('a v1');
    expect(screen.getByTestId('a').getAttribute('aria-busy')).toBe('true');
    expect(screen.getByTestId('b').textContent).toBe('');

    await act(async () => {
      finish();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByTestId('a').textContent).toBe('a v2');
  });

  it.each([
    ['load again', () => answer('v2')],
    ['fail to', () => () => Promise.reject(new Error('500'))],
  ])('keeps a saved draft until the groups near the screen %s', async (_, reply) => {
    render(<SavingList />);
    near('a');
    await settle();

    let finish = () => {};

    serverFunction.mockImplementation(
      (call) =>
        new Promise((resolve, reject) => {
          finish = () => void reply()(call).then(resolve, reject);
        }),
    );

    act(() => screen.getByRole('button', { name: 'Save' }).click());
    await settle();

    expect(asked()).toEqual(['a', 'a']);
    expect(screen.queryByText('Draft')).not.toBeNull();

    await act(async () => {
      finish();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.queryByText('Draft')).toBeNull();
  });

  it('finishes a save once the near groups load again, though a group scrolled away meanwhile', async () => {
    const answerAt = deferAll();

    render(<SavingList />);
    near('a');
    await settle();
    await answerAt(0, 'v1');
    near('b');
    await settle();
    near('b', false);
    await settle();
    act(() => screen.getByRole('button', { name: 'Save' }).click());
    await settle();
    await answerAt(1, 'v1');
    await settle();

    expect(asked()).toEqual(['a', 'b', 'a']);
    expect(screen.queryByText('Draft')).not.toBeNull();

    await answerAt(2, 'v2');

    expect(screen.getByTestId('a').textContent).toBe('a v2');
    expect(screen.queryByText('Draft')).toBeNull();

    near('b');
    await settle();

    expect(screen.getByTestId('b').textContent).toBe('');
    expect(asked()).toEqual(['a', 'b', 'a', 'b']);
  });

  it('keeps a saved draft while the group near the screen loads its first rows', async () => {
    const answerAt = deferAll();

    render(<SavingList />);
    near('a');
    await settle();
    act(() => screen.getByRole('button', { name: 'Save' }).click());
    await settle();

    expect(screen.queryByText('Draft')).not.toBeNull();

    await answerAt(0, 'v1');

    expect(screen.queryByText('Draft')).not.toBeNull();

    await answerAt(1, 'v2');

    expect(screen.getByTestId('a').textContent).toBe('a v2');
    expect(screen.queryByText('Draft')).toBeNull();
  });

  it('waits for one request before the next, which skips the groups passed meanwhile', async () => {
    const answers: (() => void)[] = [];

    serverFunction.mockImplementation(
      (call) =>
        new Promise((resolve) => {
          answers.push(() => void answer('v1')(call).then(resolve));
        }),
    );

    render(<List render="1" />);
    near('a');
    await settle();
    near('a', false);
    near('b');
    await settle();
    near('b', false);
    near('c');
    await settle();

    expect(asked()).toEqual(['a']);

    await act(async () => {
      answers[0]();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(asked()).toEqual(['a', 'c']);
    expect(screen.getByTestId('a').textContent).toBe('');

    near('a');
    await settle();

    expect(screen.getByTestId('a').textContent).toBe('a v1');
    expect(asked()).toHaveLength(2);
  });

  it('shows no rows of the filter before, even when they arrive late', async () => {
    const answers: (() => void)[] = [];

    serverFunction.mockImplementation(
      (call) =>
        new Promise((resolve) => {
          const version = `v${answers.length + 1}`;

          answers.push(() => void answer(version)(call).then(resolve));
        }),
    );

    const { rerender } = render(<List render="1" />);

    near('a');
    await settle();
    rerender(<List render="2" search="x" />);
    await settle();

    await act(async () => {
      answers[0]();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(asked()).toEqual(['a', 'a']);
    expect(screen.getByTestId('a').textContent).toBe('');

    await act(async () => {
      answers[1]();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByTestId('a').textContent).toBe('a v2');
  });

  it.each(Array.from({ length: 150 }, (_, seed) => seed + 1))(
    'ends with the newest rows of every group near the screen (seed %i)',
    async (seed) => {
      let state = seed;

      const random = (below: number) => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;

        return Math.floor((state / 2 ** 32) * below);
      };

      let version = 1;
      let search = '';
      let online = true;
      const nearNow = new Set<string>();

      serverFunction.mockImplementation((call) => {
        const answered = answer(
          `v${version} ${(call.args.where.title as { like: string }).like}`,
          (text) => <Rows>{text}</Rows>,
        )(call);

        return new Promise((resolve, reject) => {
          const works = online && random(8) > 0;

          setTimeout(() => (works ? resolve(answered) : reject(new Error('500'))), random(900));
        });
      });

      const { rerender } = render(<List render="1" search="" />);

      const scroll = (id: string, isNear: boolean) => {
        near(id, isNear);
        if (isNear) nearNow.add(id);
        else nearNow.delete(id);
      };

      const steps: (() => void)[] = [
        () => scroll('abc'[random(3)], true),
        () => scroll('abc'[random(3)], true),
        () => scroll('abc'[random(3)], false),
        () => {
          version += 1;
          rerender(<List render={String(version)} search={search} />);
        },
        () => {
          version += 1;
          search = 'xy'[random(2)];
          rerender(<List render={String(version)} search={search} />);
        },
        () => {
          online = random(2) === 0;
          if (online) act(() => void window.dispatchEvent(new Event('online')));
        },
      ];

      for (let step = 0; step < 15; step++) {
        steps[random(steps.length)]();
        await act(() => vi.advanceTimersByTimeAsync(random(500)));
      }

      online = true;

      for (let turn = 0; turn < 40; turn++) {
        act(() => screen.queryByRole('button', { name: 'Retry' })?.click());
        await act(() => vi.advanceTimersByTimeAsync(200));
      }

      for (const id of 'abc') {
        expect(screen.getByTestId(id).textContent).toBe(
          nearNow.has(id) ? `${id} v${version} ${search}` : '',
        );
      }

      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
      expect(screen.getByRole('status').textContent).toBe(
        [...[...nearNow].map((id) => `${id}1`), 'first'].sort().join(),
      );
    },
  );
});
