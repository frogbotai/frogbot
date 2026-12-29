import { render, screen, waitFor } from '@testing-library/react';
import type { PayloadRequest, ServerProps } from 'payload';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const find = vi.fn();
const listAgents = vi.fn();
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

vi.mock('frogbot', () => ({
  getCachedFrogBot: () => ({
    config: { chat: { enabled: true, chatsSlug: 'conversations', messagesSlug: 'turns' } },
  }),
}));

vi.mock('frogbot/internal', () => ({
  attachRegisteredFrogBot: (req: unknown) => req,
  listAgents: (args: unknown) => listAgents(args),
  PERSON_CHATS: { kind: { not_equals: 'consult' } },
}));

vi.mock('../../../../../../packages/ui/src/nav/NavSection', () => ({
  NavSection: ({ children, title }: React.PropsWithChildren<{ title: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
}));

import { AgentsSection } from '../../../../../../packages/ui/src/admin/elements/Nav/AgentsSection';
import { NavAdapterProvider } from '../../../../../../packages/ui/src/nav/adapter';

const pages = [
  { slug: 'questioner', profile: { name: 'Questioner agent', avatar: '/q.png' } },
  { slug: 'searcher', profile: { name: 'Searcher agent' } },
];

function props(segments?: string[]): { req: PayloadRequest } & ServerProps {
  const req = { user: { id: 'user-1' } } as PayloadRequest;

  return {
    i18n: {} as ServerProps['i18n'],
    params: segments ? { segments } : {},
    payload: { config: { routes: { admin: '/control' } }, find },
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

describe('AgentsSection', () => {
  beforeEach(() => {
    find.mockReset();
    listAgents.mockReset();
    listAgents.mockResolvedValue(pages);
    pathname = '/control';
    push.mockReset();

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ docs: [], totalDocs: 0, page: 1 }))),
    );
  });

  it('links to each agent page, with no chats listed while no agent page is open', async () => {
    render(await AgentsSection(props()), { wrapper: InNav });

    expect(screen.getByRole('region', { name: 'Agents' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Questioner agent' }).getAttribute('href')).toBe(
      '/control/agents/questioner',
    );
    expect(screen.getByRole('link', { name: 'Searcher agent' }).getAttribute('href')).toBe(
      '/control/agents/searcher',
    );
    expect(find).not.toHaveBeenCalled();
    expect(listAgents).toHaveBeenCalledWith(expect.objectContaining({ pages: true }));
    expect(screen.queryAllByRole('button', { name: 'Chat actions' })).toHaveLength(0);
  });

  it("lists the open agent's chats under it, and marks it active", async () => {
    pathname = '/control/agents/questioner/7';

    find.mockResolvedValueOnce({
      docs: [
        { id: 7, title: 'Staging deploy', lastMessageAt: '2026-12-10T00:00:00.000Z' },
        { id: 8, title: '' },
      ],
    });

    const componentProps = props(['agents', 'questioner', '7']);
    render(await AgentsSection(componentProps), { wrapper: InNav });

    expect(find).toHaveBeenCalledWith({
      collection: 'conversations',
      depth: 0,
      limit: 10,
      overrideAccess: false,
      req: componentProps.req,
      sort: '-lastMessageAt',
      where: { and: [{ kind: { not_equals: 'consult' } }, { agent: { equals: 'questioner' } }] },
    });
    expect(
      screen.getByRole('link', { name: 'Questioner agent' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByRole('link', { name: 'Staging deploy' }).getAttribute('href')).toBe(
      '/control/agents/questioner/7',
    );
    expect(screen.getByRole('link', { name: 'Untitled' }).getAttribute('href')).toBe(
      '/control/agents/questioner/8',
    );
    expect(screen.getAllByRole('button', { name: 'Chat actions' })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Searcher agent' }).getAttribute('aria-current')).toBe(
      null,
    );
  });

  it('fetches only that agent’s chats when the open page has no server list', async () => {
    pathname = '/control/agents/searcher';

    render(await AgentsSection(props()), { wrapper: InNav });

    await waitFor(() => expect(fetch).toHaveBeenCalled());

    expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toContain(
      'where%5Bagent%5D%5Bequals%5D=searcher',
    );
  });

  it('renders nothing when no agent has a page, or for a signed-out request', async () => {
    listAgents.mockResolvedValueOnce([]);

    expect(await AgentsSection(props())).toBeNull();

    const signedOut = props();
    signedOut.req.user = null;

    expect(await AgentsSection(signedOut)).toBeNull();
  });
});
