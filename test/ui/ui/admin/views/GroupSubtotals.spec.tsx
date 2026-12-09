import { act, render, waitFor } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const serverFunction = vi.hoisted(() => vi.fn(() => Promise.resolve(undefined)));

vi.mock('@payloadcms/ui', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;

  return {
    Popup: ({
      button,
      buttonAriaLabel,
      render,
    }: {
      button: ReactNode;
      buttonAriaLabel: string;
      render: (args: { close: () => void }) => ReactNode;
    }) => (
      <div aria-label={buttonAriaLabel} role="group">
        {button}
        <div role="menu">{render({ close: () => undefined })}</div>
      </div>
    ),
    PopupList: {
      Button: ({
        active,
        children,
        onClick,
      }: {
        active?: boolean;
        children: ReactNode;
        onClick: () => void;
      }) => (
        <button data-active={active} onClick={onClick} role="menuitem" type="button">
          {children}
        </button>
      ),
      ButtonGroup: Pass,
    },
    useLocale: () => ({ code: 'en' }),
    useServerFunctions: () => ({ serverFunction }),
    useConfig: () => ({ config: { admin: { dateFormat: 'yyyy-MM-dd' }, routes: { api: '/api' } } }),
    useTableColumns: () => ({
      columns: [
        { accessor: 'name', active: true, field: { name: 'name', label: 'Name', type: 'text' } },
        {
          accessor: 'amount',
          active: true,
          field: { name: 'amount', label: 'Amount', type: 'number' },
        },
        {
          accessor: 'margin',
          active: true,
          field: { name: 'margin', label: 'Margin', type: 'number' },
        },
        {
          accessor: 'closedAt',
          active: true,
          field: { name: 'closedAt', label: 'Closed', type: 'date' },
        },
      ],
    }),
    useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
  };
});

const { ListSummary } =
  await import('../../../../../packages/ui/src/admin/views/List/summary/ListSummary.client.js');

type Pending = { resolve: (response: Response) => void; url: string; init?: RequestInit };

function mockFetch() {
  const calls: Pending[] = [];
  const fetch = vi.fn(
    (url: string, init?: RequestInit) =>
      new Promise<Response>((resolve) => {
        calls.push({ init, resolve, url });
      }),
  );

  vi.stubGlobal('fetch', fetch);

  return calls;
}

const json = (body: unknown, ok = true) =>
  ({ json: () => Promise.resolve(body), ok }) as unknown as Response;

async function settle(call: Pending | undefined, response: Response) {
  await act(async () => {
    call?.resolve(response);
    await Promise.resolve();
  });
}

function Table({ children }: { children?: ReactNode }) {
  return (
    <div className="table">
      <div>
        <table>
          <thead>
            <tr>
              <th id="heading-_select" />
              <th data-column="name" />
              <th data-column="amount" />
              <th data-column="margin" />
              <th id="heading-closedAt" />
            </tr>
          </thead>
          <tbody>
            <tr>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      {children}
    </div>
  );
}

const columns = {
  name: { kind: 'other', operations: ['count'] },
  amount: { kind: 'number', operations: ['count', 'sum', 'avg', 'min', 'max'] },
  closedAt: { kind: 'date', operations: ['count', 'min', 'max'] },
} as const;

const grouped = json({
  groups: [
    { group: { stage: 'lead' }, values: { amount: 30, name: 3 } },
    { group: { stage: 'won' }, values: { amount: 5, name: 3 } },
  ],
});

function Group({ collapsed, id, table }: { collapsed?: boolean; id: string; table?: boolean }) {
  return (
    <section
      className={collapsed ? 'fb-list-group fb-list-group--collapsed' : 'fb-list-group'}
      data-group-id={id}
    >
      <div className="fb-list-group__heading">{id}</div>
      {table ? <Table /> : null}
    </section>
  );
}

async function renderGroups(children: ReactNode) {
  const calls = mockFetch();
  const ref = createRef<HTMLDivElement>();
  const result = render(
    <div ref={ref}>
      {children}
      <ListSummary
        collectionSlug="deals"
        columns={columns}
        containerRef={ref}
        defaults={{ amount: 'sum', name: 'count' }}
        groupBy="stage"
        preferenceKey="collection-deals-view-list"
        saved={{}}
      />
    </div>,
  );

  await waitFor(() =>
    expect(calls.some((call) => String(call.init?.body).includes('groupBy'))).toBe(true),
  );

  await settle(
    calls.find((call) => String(call.init?.body).includes('groupBy')),
    grouped,
  );

  return result.container;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GroupSubtotals', () => {
  it('totals collapsed groups beside their count when every group is collapsed', async () => {
    const container = await renderGroups(
      <>
        <Group collapsed id="string:lead" />
        <Group collapsed id="string:won" />
      </>,
    );

    await waitFor(() =>
      expect(
        Array.from(container.querySelectorAll('.fb-list-group__total'), (node) => node.textContent),
      ).toEqual(['30', '5']),
    );
  });

  it('leaves an expanded group with no rows without a header total', async () => {
    const container = await renderGroups(
      <>
        <Group id="string:lead" />
        <Group collapsed id="string:won" />
      </>,
    );

    await waitFor(() =>
      expect(container.querySelectorAll('.fb-list-group__total')).toHaveLength(1),
    );

    expect(
      container.querySelector('[data-group-id="string:lead"] .fb-list-group__total'),
    ).toBeNull();
  });

  it('names the operation beside each subtotal', async () => {
    const container = await renderGroups(<Group id="string:lead" table />);

    await waitFor(() =>
      expect(container.querySelector('.fb-list-subtotal [data-column="amount"]')?.textContent).toBe(
        'Sum30',
      ),
    );

    expect(container.querySelector('.fb-list-subtotal th')?.textContent).toBe('SubtotalCount3');
  });
});
