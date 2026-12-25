import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NotificationsBellProps } from '../../../packages/plugins/plugin-notifications/src/rsc/NotificationsBell.js';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));

vi.mock('@frogbotai/ui/admin', () => ({
  Button: ({
    children,
    el,
    onClick,
    url,
  }: {
    children: ReactNode;
    el?: string;
    onClick?: () => void;
    url?: string;
  }) =>
    el === 'link' ? (
      <a href={url}>{children}</a>
    ) : (
      <button onClick={onClick} type="button">
        {children}
      </button>
    ),
  PayloadLink: ({
    children,
    ...props
  }: {
    children: ReactNode;
    className?: string;
    href: string;
  }) => <a {...props}>{children}</a>,
  SetStepNav: () => null,
  toast: { error: vi.fn() },
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' } } }),
  useRouter: () => router,
  ViewTabs: ({ tabs }: { tabs: { active: boolean; href: string; label: string }[] }) => (
    <nav>
      {tabs.map((tab) => (
        <a aria-current={tab.active ? 'page' : undefined} href={tab.href} key={tab.href}>
          {tab.label}
        </a>
      ))}
    </nav>
  ),
}));

const { NotificationsBell } =
  await import('../../../packages/plugins/plugin-notifications/src/rsc/NotificationsBell.js');

const { Inbox } =
  await import('../../../packages/plugins/plugin-notifications/src/client/Inbox.js');

const { BellLink } =
  await import('../../../packages/plugins/plugin-notifications/src/client/BellLink.js');

const options = { notify: vi.fn(), slug: 'notifications', userSlug: 'users' };

function request(totalDocs: number, admin = '/admin') {
  const count = vi.fn(() => Promise.resolve({ totalDocs }));

  return {
    count,
    req: {
      frogbot: {
        config: { custom: { 'plugin-notifications': options }, routes: { admin } },
        count,
      },
    } satisfies NonNullable<NotificationsBellProps['req']>,
  };
}

async function bell(props: NotificationsBellProps) {
  const node = await NotificationsBell(props);

  return node ? renderToStaticMarkup(node) : '';
}

describe('NotificationsBell', () => {
  it("counts the user's unread notifications with their access and links to the inbox", async () => {
    const { count, req } = request(3);
    const html = await bell({ req, user: { collection: 'users', id: 7 } });

    expect(html).toContain('href="/admin/notifications"');
    expect(html).toContain('aria-label="Notifications, 3 unread"');
    expect(html).toContain('>3</span>');
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'notifications',
        overrideAccess: false,
        req,
        where: { and: [{ user: { equals: 7 } }, { readAt: { exists: false } }] },
      }),
    );
  });

  it('shows no badge at zero, caps it at 99+, and handles a root admin route', async () => {
    const none = await bell({
      req: request(0, '/').req,
      user: { collection: 'users', id: 1 },
    });

    expect(none).toContain('href="/notifications"');
    expect(none).not.toContain('fb-bell__badge');
    expect(await bell({ req: request(250).req, user: { collection: 'users', id: 1 } })).toContain(
      '>99+</span>',
    );
  });

  it('renders nothing signed out, for another auth collection, or without the plugin', async () => {
    expect(await bell({ req: request(1).req, user: null })).toBe('');
    expect(await bell({ req: request(1).req, user: { collection: 'customers', id: 1 } })).toBe('');
    expect(
      await bell({
        req: { frogbot: { ...request(1).req.frogbot, config: { routes: { admin: '/admin' } } } },
        user: { collection: 'users', id: 1 },
      }),
    ).toBe('');
    expect(await bell({ req: {}, user: { collection: 'users', id: 1 } })).toBe('');
  });
});

describe('BellLink', () => {
  const fetchMock = vi.fn();
  const count = (totalDocs: number) => new Response(JSON.stringify({ totalDocs }));
  const badgeText = () => document.querySelector('.fb-bell__badge')?.textContent ?? null;
  const tick = () => act(() => vi.advanceTimersByTimeAsync(30_000));

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('checks the unread count every 30 seconds while the page stays open', async () => {
    fetchMock.mockResolvedValueOnce(count(5)).mockResolvedValueOnce(count(0));

    render(
      <BellLink href="/admin/notifications" slug="notifications" unread={2}>
        bell
      </BellLink>,
    );

    expect(badgeText()).toBe('2');

    await act(() => vi.advanceTimersByTimeAsync(29_000));

    expect(fetchMock).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(1_000));

    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/count?where[readAt][exists]=false', {
      credentials: 'include',
    });
    expect(badgeText()).toBe('5');
    expect(screen.getByRole('link').getAttribute('aria-label')).toBe('Notifications, 5 unread');

    await tick();

    expect(badgeText()).toBeNull();
  });

  it('skips checks while the tab is hidden and keeps the count when a check fails', async () => {
    render(
      <BellLink href="/admin/notifications" slug="notifications" unread={2}>
        bell
      </BellLink>,
    );

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    await tick();

    expect(fetchMock).not.toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 403 }));
    await tick();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await tick();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(badgeText()).toBe('2');
  });

  it('shows the server count again after a page change', async () => {
    fetchMock.mockResolvedValueOnce(count(5));
    const view = render(
      <BellLink href="/admin/notifications" slug="notifications" unread={2}>
        bell
      </BellLink>,
    );

    await tick();

    expect(badgeText()).toBe('5');

    view.rerender(
      <BellLink href="/admin/notifications" slug="notifications" unread={1}>
        bell
      </BellLink>,
    );

    expect(badgeText()).toBe('1');
  });
});

describe('Inbox', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    router.push.mockReset();
    router.refresh.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const items = [
    {
      createdAt: '2026-11-15T10:00:00.000Z',
      excerpt: '@Sam can you check the logs?',
      id: 2,
      link: '/admin/collections/deals/1',
      title: 'Ana mentioned you in a comment',
    },
    {
      createdAt: '2026-11-14T10:00:00.000Z',
      id: 1,
      link: '/admin',
      readAt: '2026-11-14T11:00:00.000Z',
      title: 'Job failed',
    },
  ];

  it('marks unread items and shows the excerpt', () => {
    render(<Inbox items={items} slug="notifications" />);

    const unread = screen.getByRole('button', { name: /Ana mentioned you/ });

    expect(unread.className).toContain('fb-inbox__item--unread');
    expect(unread.textContent).toContain('@Sam can you check the logs?');
    expect(screen.getByRole('button', { name: /Job failed/ }).className).not.toContain('--unread');
  });

  it('opening an unread item marks it read, then follows its link', async () => {
    render(<Inbox items={items} slug="notifications" />);

    const unread = screen.getByRole('button', { name: /Ana mentioned you/ });

    fireEvent.click(unread);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/admin/collections/deals/1'));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/api/notifications/2');
    expect(init.method).toBe('PATCH');
    expect(Object.keys(JSON.parse(String(init.body)))).toEqual(['readAt']);
    expect(unread.className).not.toContain('--unread');
  });

  it("opening a read item doesn't write, and a failed write keeps the item unread", async () => {
    render(<Inbox items={items} slug="notifications" />);

    fireEvent.click(screen.getByRole('button', { name: /Job failed/ }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/admin'));

    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(new Response('{}', { status: 403 }));

    const unread = screen.getByRole('button', { name: /Ana mentioned you/ });

    fireEvent.click(unread);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(unread.className).toContain('--unread');
  });

  const open = (link: string) => {
    render(
      <Inbox
        items={[{ createdAt: items[1].createdAt, id: 3, link, readAt: 'x', title: 'Odd' }]}
        slug="notifications"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Odd/ }));
  };

  it.each([
    'javascript:alert(1)',
    '/\\evil.com',
    '/\t/evil.com',
    '/api/users/logout',
    '/administrator',
    'http://evil.com/',
  ])('never follows %j, which is not an admin path or an https URL', async (link) => {
    const assign = vi.fn();

    vi.stubGlobal('location', { ...window.location, assign });
    open(link);
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());

    expect(router.push).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('follows an https URL in the browser', async () => {
    const assign = vi.fn();

    vi.stubGlobal('location', { ...window.location, assign });
    open('https://status.example.com/');
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://status.example.com/'));

    expect(router.push).not.toHaveBeenCalled();
  });

  it('says so when there are none, and offers all when unread-only is empty', () => {
    const { unmount } = render(<Inbox items={[]} slug="notifications" />);

    expect(screen.getByText("You're all caught up")).toBeTruthy();

    unmount();

    render(<Inbox filter="unread" items={[]} slug="notifications" />);

    expect(screen.getByText('No unread notifications')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Show all' }).getAttribute('href')).toBe('?filter=all');
  });

  it('switches between all and unread with the count, and loads more in the same filter', () => {
    render(<Inbox filter="unread" items={items} more={100} slug="notifications" unread={3} />);

    const all = screen.getByRole('link', { name: 'All' });
    const unread = screen.getByRole('link', { name: 'Unread (3)' });

    expect(all.getAttribute('href')).toBe('?filter=all');
    expect(all.getAttribute('aria-current')).toBeNull();
    expect(unread.getAttribute('href')).toBe('?filter=unread');
    expect(unread.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Load more' }).getAttribute('href')).toBe(
      '?filter=unread&limit=100',
    );
  });

  it('marks all read in one request, then refreshes', async () => {
    render(<Inbox items={items} slug="notifications" unread={1} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/api/notifications?where[readAt][exists]=false&limit=0');
    expect(init.method).toBe('PATCH');
    expect(screen.getByRole('button', { name: /Ana mentioned you/ }).className).not.toContain(
      '--unread',
    );
    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();
  });

  it('after Mark all read, a notification that arrives later is unread and opening it marks it read', async () => {
    const { rerender } = render(<Inbox items={items} slug="notifications" unread={1} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());

    const fresh = {
      createdAt: '2026-11-16T10:00:00.000Z',
      id: 3,
      link: '/admin',
      title: 'Kim mentioned you',
    };

    rerender(<Inbox items={[fresh]} slug="notifications" unread={1} />);

    expect(screen.getByRole('button', { name: /Kim mentioned you/ }).className).toContain(
      '--unread',
    );
    expect(screen.getByRole('button', { name: 'Mark all read' })).toBeTruthy();

    fetchMock.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Kim mentioned you/ }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('hides Mark all read with nothing unread, and keeps items unread when it fails', async () => {
    const { unmount } = render(<Inbox items={items} slug="notifications" />);

    expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();

    unmount();

    fetchMock.mockResolvedValue(new Response('{}', { status: 403 }));
    render(<Inbox items={items} slug="notifications" unread={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    expect(router.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Ana mentioned you/ }).className).toContain(
      '--unread',
    );
  });
});
