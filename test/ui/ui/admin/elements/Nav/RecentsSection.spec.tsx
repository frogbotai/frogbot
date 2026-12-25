import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PayloadRequest, ServerProps } from 'payload';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const find = vi.fn();
const fetch = vi.fn();
let pathname = '/control';
const push = vi.fn();

vi.mock('@payloadcms/ui', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
  Link: ({ children, href, ...props }: React.ComponentProps<'a'>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useTranslation: () => ({ i18n: { t: (key: string) => key } }),
}));

const enabledChat = { enabled: true, chatsSlug: 'conversations' };
let chat: { enabled: boolean } = enabledChat;

vi.mock('frogbot', () => ({ getCachedFrogBot: () => ({ config: { chat } }) }));

vi.mock('../../../../../../packages/ui/src/nav/NavSection', () => ({
  NavSection: ({ children, title }: React.PropsWithChildren<{ title: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
}));

import { RecentsSection } from '../../../../../../packages/ui/src/admin/elements/Nav/RecentsSection';
import { NavAdapterProvider } from '../../../../../../packages/ui/src/nav/adapter';
import { NavSection } from '../../../../../../packages/ui/src/nav/NavSection';
import { bucketRecents } from '../../../../../../packages/ui/src/nav/RecentChats';

function props(): { req: PayloadRequest } & ServerProps {
  const req = { user: { id: 'user-1' } } as PayloadRequest;

  return {
    i18n: {} as ServerProps['i18n'],
    payload: {
      config: { routes: { admin: '/control' } },
      find,
    },
    req,
    user: req.user,
  } as unknown as { req: PayloadRequest } & ServerProps;
}

function InNav({ children }: React.PropsWithChildren) {
  return (
    <NavAdapterProvider navigate={push} pathname={pathname}>
      {children}
    </NavAdapterProvider>
  );
}

describe('RecentsSection', () => {
  beforeEach(() => {
    chat = enabledChat;
    fetch.mockReset();
    find.mockReset();
    pathname = '/control';
    push.mockReset();

    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));
  });

  it('queries with authenticated access and renders normalized seeds on first paint', async () => {
    find.mockResolvedValueOnce({
      docs: [
        { id: 'chat/1', title: 'Latest chat' },
        { id: 2, title: null },
      ],
    });

    const componentProps = props();
    render(await RecentsSection(componentProps), { wrapper: InNav });

    expect(screen.getByRole('region', { name: 'Recents' })).not.toBeNull();
    expect(find).toHaveBeenCalledWith({
      collection: 'conversations',
      depth: 0,
      limit: 30,
      overrideAccess: false,
      req: componentProps.req,
      sort: '-lastMessageAt',
      where: { kind: { not_equals: 'consult' } },
    });
    expect(screen.getByRole('link', { name: 'Latest chat' }).getAttribute('href')).toBe(
      '/control/collections/conversations/chat%2F1',
    );
    expect(screen.getByRole('link', { name: 'Untitled' }).getAttribute('href')).toBe(
      '/control/collections/conversations/2',
    );
    expect(screen.getByRole('link', { name: 'View all' }).getAttribute('href')).toBe(
      '/control/collections/conversations',
    );
    expect(screen.getAllByRole('button', { name: 'Chat actions' })).toHaveLength(2);
  });

  it('renders without a FrogBot theme wrapper', async () => {
    find.mockResolvedValueOnce({ docs: [{ id: 1, title: 'Latest chat' }] });

    const { container } = render(await RecentsSection(props()), { wrapper: InNav });

    expect(screen.getByRole('link', { name: 'Latest chat' })).not.toBeNull();
    expect(container.querySelector('.fb-theme')).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('shows nothing, without querying, when chat is off', async () => {
    chat = { enabled: false };

    expect(await RecentsSection(props())).toBeNull();
    expect(find).not.toHaveBeenCalled();
  });

  it('shows nothing, without querying, when nobody is signed in', async () => {
    const componentProps = props();
    componentProps.req.user = null;

    expect(await RecentsSection(componentProps)).toBeNull();
    expect(find).not.toHaveBeenCalled();
  });

  it('tells a person with no chats that there are none', async () => {
    find.mockResolvedValueOnce({ docs: [] });
    render(await RecentsSection(props()), { wrapper: InNav });

    expect(screen.getByText('No recent chats')).not.toBeNull();
  });

  it('allows a replacement to compose the public section primitive', () => {
    function CustomRecentsSection() {
      return (
        <NavSection id="custom-recents" title="Recent work">
          Custom body
        </NavSection>
      );
    }

    render(<CustomRecentsSection />, { wrapper: InNav });

    expect(screen.getByRole('region', { name: 'Recent work' })).not.toBeNull();
    expect(screen.getByText('Custom body')).not.toBeNull();
  });

  it('keeps the server seed and refreshes immediately after a chat mutation', async () => {
    vi.stubGlobal('fetch', fetch);

    fetch.mockResolvedValueOnce(
      Response.json({
        docs: [{ id: 'new', title: 'New chat', agent: 'general' }],
        page: 1,
        totalDocs: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPrevPage: false,
      }),
    );

    find.mockResolvedValueOnce({ docs: [{ id: 'seed', title: 'Seed chat', agent: 'general' }] });
    render(await RecentsSection(props()), { wrapper: InNav });

    expect(screen.getByRole('link', { name: 'Seed chat' })).not.toBeNull();

    act(() => {
      window.dispatchEvent(new Event('frogbot:chats:mutated'));
    });

    expect(await screen.findByRole('link', { name: 'New chat' })).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
  });

  it('confirms a move to the trash and leaves an active recent document', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', fetch);

    fetch
      .mockResolvedValueOnce(
        Response.json({
          docs: [],
          page: 1,
          totalDocs: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: false,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          docs: [],
          page: 1,
          totalDocs: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPrevPage: false,
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    find.mockResolvedValueOnce({ docs: [{ id: 'seed', title: 'Seed chat', agent: 'general' }] });
    pathname = '/control/collections/conversations/seed';
    render(await RecentsSection(props()), { wrapper: InNav });

    await user.click(screen.getByRole('button', { name: 'Chat actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Move to trash' }));

    await vi.waitFor(() => expect(push).toHaveBeenCalledWith('/control/collections/conversations'));

    expect(fetch).toHaveBeenCalledWith(
      '/api/conversations/seed',
      expect.objectContaining({
        method: 'PATCH',
        body: expect.stringContaining('deletedAt'),
      }),
    );

    vi.unstubAllGlobals();
  });

  it('lists and deletes with the server slugs, without a manifest request', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', fetch);

    fetch.mockImplementation((_input: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? new Response(null, { status: 204 })
          : Response.json({
              docs: [{ id: 'seed', title: 'Seed chat', agent: 'general' }],
              page: 1,
              totalDocs: 1,
              totalPages: 1,
              vms: [],
            }),
      ),
    );

    find.mockResolvedValueOnce({ docs: [{ id: 'seed', title: 'Seed chat', agent: 'general' }] });
    render(await RecentsSection(props()), { wrapper: InNav });

    act(() => {
      window.dispatchEvent(new Event('frogbot:chats:mutated'));
    });

    await user.click(screen.getByRole('button', { name: 'Chat actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('checkbox', { name: 'Delete permanently' }));
    await user.click(await screen.findByRole('button', { name: 'Delete permanently' }));

    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/conversations/seed',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );

    const paths = fetch.mock.calls.map(([input]) => String(input).split('?')[0]);

    expect(paths).not.toContain('/api/frogbot');
    expect(paths).not.toContain('/api/turns');

    vi.unstubAllGlobals();
  });

  it('revalidates on focus and the refresh interval', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetch);
    const result = {
      docs: [],
      page: 1,
      totalDocs: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: false,
    };

    fetch.mockResolvedValue(Response.json(result));
    find.mockResolvedValueOnce({ docs: [] });
    render(await RecentsSection(props()), { wrapper: InNav });

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await act(async () => vi.advanceTimersByTimeAsync(30_000));

    expect(fetch).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('buckets exact local-day boundaries and omits empty groups', () => {
    const now = new Date(2026, 7, 23, 12);
    const at = (days: number, offset = 0) => new Date(2026, 7, 23 - days).getTime() + offset;
    const docs = [
      { id: 'today', agent: '', lastMessageAt: new Date(at(0)).toISOString() },
      { id: 'today-before', agent: '', lastMessageAt: new Date(at(0, -1)).toISOString() },
      { id: 'yesterday', agent: '', lastMessageAt: new Date(at(1)).toISOString() },
      { id: 'yesterday-before', agent: '', lastMessageAt: new Date(at(1, -1)).toISOString() },
      { id: 'seven-after', agent: '', lastMessageAt: new Date(at(7, 1)).toISOString() },
      { id: 'seven', agent: '', lastMessageAt: new Date(at(7)).toISOString() },
      { id: 'thirty-after', agent: '', lastMessageAt: new Date(at(30, 1)).toISOString() },
      { id: 'thirty', agent: '', lastMessageAt: new Date(at(30)).toISOString() },
    ];

    expect(
      bucketRecents(docs, now).map(({ label, docs: bucketDocs }) => [
        label,
        bucketDocs.map(({ id }) => id),
      ]),
    ).toEqual([
      ['Today', ['today']],
      ['Yesterday', ['today-before', 'yesterday']],
      ['Previous 7 days', ['yesterday-before', 'seven-after']],
      ['Previous 30 days', ['seven', 'thirty-after']],
      ['Older', ['thirty']],
    ]);
    expect(bucketRecents([docs[0]], now).map(({ label }) => label)).toEqual(['Today']);
  });

  it('renders nonempty groups in order and tracks the active admin route', async () => {
    find.mockResolvedValue({
      docs: [
        { id: 'today', title: 'Today chat', agent: '', lastMessageAt: new Date().toISOString() },
        { id: 'old', title: 'Old chat', agent: '', lastMessageAt: '2020-01-01T00:00:00.000Z' },
      ],
    });

    pathname = '/control/collections/conversations/today';
    const view = render(await RecentsSection(props()), { wrapper: InNav });

    expect(
      screen.getAllByRole('heading').map(({ textContent }: HTMLElement) => textContent),
    ).toEqual(['Today', 'Older']);
    expect(screen.getByRole('link', { name: 'Today chat' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: 'Old chat' }).getAttribute('aria-current')).toBeNull();

    pathname = '/control/collections/conversations/old';
    view.rerender(await RecentsSection(props()));

    expect(screen.getByRole('link', { name: 'Old chat' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });
});
