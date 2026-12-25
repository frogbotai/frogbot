import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectionsPage } from '../../../../../packages/ui/src/admin/views/Connections/ConnectionsPage.client.js';
import { ConnectionsViewClient } from '../../../../../packages/ui/src/admin/views/Connections/ConnectionsView.client.js';
import { ConnectionsView } from '../../../../../packages/ui/src/admin/views/Connections/index.js';
import {
  connectionInput,
  initialConnectionValue,
  projectConnectionSchema,
} from '../../../../../packages/ui/src/admin/views/Connections/schema.js';
import type {
  ConnectionItem,
  ConnectionPiece,
  ConnectionSlot,
} from '../../../../../packages/ui/src/admin/views/Connections/types.js';

const attachRegisteredFrogBot = vi.hoisted(() => vi.fn((req: object) => req));
const setStepNav = vi.hoisted(() => vi.fn());

vi.mock('frogbot/internal', () => ({ attachRegisteredFrogBot }));
vi.mock('@payloadcms/ui', () => ({ useStepNav: () => ({ setStepNav }) }));

const pieces: ConnectionPiece[] = [
  { slug: 'mail', label: 'Mail', oauth: true, secretSchema: { type: 'string' } },
  { slug: 'static', label: 'Static', oauth: false, secretSchema: { type: 'string' } },
];

const row = {
  id: 'connection/1',
  piece: 'mail',
  method: 'oauth' as const,
  status: 'active' as const,
  account: { label: 'Work', email: 'work@example.com' },
};

const props = {
  apiPath: '/custom-api/connections',
  returnTo: '/control/settings/connections',
  pieces,
  initialConnections: [row],
};

const fetchMock = vi.fn();

beforeEach(() => {
  attachRegisteredFrogBot.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);

  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function asNextAdminRequest(req: { frogbot?: unknown }) {
  const { frogbot } = req;

  attachRegisteredFrogBot.mockImplementationOnce((bare) => Object.assign(bare, { frogbot }));
  Reflect.deleteProperty(req, 'frogbot');
}

describe('linked accounts', () => {
  it.each([
    { adminRequest: false, prepare: (_req: { frogbot?: unknown }) => undefined },
    { adminRequest: true, prepare: asNextAdminRequest },
  ])(
    'projects safe owner metadata with a Next admin request: $adminRequest',
    async ({ prepare }) => {
      const list = vi.fn().mockResolvedValue([
        {
          ...row,
          isDefault: true,
          scopes: ['mail.read'],
          credential: 'ciphertext',
          owner: 'private-owner',
          account: { ...row.account, token: 'private-token' },
        },
      ]);

      const req = {
        user: { id: 1 },
        frogbot: {
          config: {
            connections: {
              enabled: true,
              entries: {
                mail: {
                  piece: { piece: 'mail', oauth: { clientSecret: 'oauth-secret' } },
                  oauth: true,
                  secret: true,
                  scopes: ['mail.read'],
                  secretSchema: {
                    type: 'string',
                    default: 'credential-default',
                    examples: ['credential-example'],
                  },
                },
              },
              apps: {},
            },
          },
          connections: { list },
        },
      };

      prepare(req);
      const view = await ConnectionsView({
        initPageResult: { req },
        payload: { config: { routes: { api: '/custom-api', admin: '/control' } } },
      } as never);

      expect(list).toHaveBeenCalledWith({ req });
      expect(view?.props.apiPath).toBe('/custom-api/connections');
      expect(view?.props.returnTo).toBe('/control/settings/connections');
      expect(view?.props.pieces[0].scopes).toEqual(['mail.read']);
      expect(view?.props.initialConnections[0].scopes).toEqual(['mail.read']);
      expect(view?.props.initialConnections[0].isDefault).toBe(true);

      const serialized = JSON.stringify(view?.props);

      for (const secret of [
        'ciphertext',
        'private-owner',
        'private-token',
        'oauth-secret',
        'credential-default',
        'credential-example',
      ]) {
        expect(serialized).not.toContain(secret);
      }
    },
  );

  it('is the default view of the connections collection', async () => {
    const req = {
      user: { id: 1 },
      i18n: { language: 'en', fallbackLanguage: 'en' },
      frogbot: {
        config: {
          connections: {
            enabled: true,
            slug: 'connections',
            entries: {
              mail: {
                piece: { piece: 'mail' },
                oauth: true,
                secret: false,
                icon: 'https://example.com/mail.svg',
              },
            },
            apps: {},
          },
        },
        connections: { list: vi.fn().mockResolvedValue([row]) },
      },
    };

    const view = await ConnectionsView({
      initPageResult: {
        req,
        collectionConfig: { slug: 'connections', labels: { plural: 'Connections' } },
      },
      payload: { config: { routes: { api: '/custom-api', admin: '/control' } } },
    } as never);

    expect(view?.type).toBe(ConnectionsPage);
    expect(view?.props.title).toBe('Connections');
    expect(view?.props.children.props).toMatchObject({
      returnTo: '/control/collections/connections',
      pieces: [{ slug: 'mail', icon: 'https://example.com/mail.svg' }],
    });

    render(view);

    expect(screen.getByRole('heading', { level: 1, name: 'Connections' })).toBeTruthy();
    expect(screen.getByText('Work')).toBeTruthy();
    expect(setStepNav).toHaveBeenCalledWith([{ label: 'Connections' }]);
  });

  it('shows piece logos once loaded and falls back to the link icon', () => {
    const { container } = render(
      <ConnectionsViewClient
        {...props}
        pieces={[{ ...pieces[0], icon: 'https://example.com/mail.svg' }, pieces[1]]}
      />,
    );

    const rowIcon = container.querySelector(
      '.frogbot-connections__group-header .frogbot-connections__icon',
    )!;

    const rowLogo = rowIcon.querySelector('img')!;

    expect(rowLogo.getAttribute('src')).toBe('https://example.com/mail.svg');
    expect(rowLogo.hidden).toBe(true);
    expect(rowIcon.querySelector('svg')).not.toBeNull();

    vi.spyOn(rowLogo, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(rowLogo, 'naturalWidth', 'get').mockReturnValue(24);
    fireEvent.load(rowLogo);

    expect(rowLogo.hidden).toBe(false);
    expect(rowIcon.querySelector('svg')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    const mail = screen.getByRole('button', { name: /Mail OAuth/ });
    const staticPiece = screen.getByRole('button', { name: /^Static Static credentials/ });
    const logo = mail.querySelector('img')!;

    expect(logo.getAttribute('alt')).toBe('');
    expect(staticPiece.querySelector('img')).toBeNull();
    expect(staticPiece.querySelector('.frogbot-connections__icon svg')).not.toBeNull();

    fireEvent.error(logo);

    expect(mail.querySelector('img')).toBeNull();
    expect(mail.querySelector('.frogbot-connections__icon svg')).not.toBeNull();
  });

  it.each([
    { naturalWidth: 0, logo: false },
    { naturalWidth: 24, logo: true },
  ])(
    'settles an image already complete at mount without load events: width $naturalWidth',
    ({ naturalWidth, logo }) => {
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(naturalWidth);

      const { container } = render(
        <ConnectionsViewClient
          {...props}
          pieces={[{ ...pieces[0], icon: 'https://example.com/broken.png' }]}
        />,
      );

      const icon = container.querySelector(
        '.frogbot-connections__group-header .frogbot-connections__icon',
      )!;

      expect(icon.querySelector('img:not([hidden])') !== null).toBe(logo);
      expect(icon.querySelector('svg') !== null).toBe(!logo);
    },
  );

  it('shows needs re-link for an active OAuth row missing a piece scope', () => {
    const status = (connection: Partial<ConnectionItem>) => {
      const { container, unmount } = render(
        <ConnectionsViewClient
          {...props}
          pieces={[{ ...pieces[0], scopes: ['mail.read', 'mail.labels'] }]}
          initialConnections={[{ ...row, ...connection }]}
        />,
      );

      const element = container.querySelector('.frogbot-connections__status')!;
      const result = { text: element.textContent, className: element.className };
      unmount();

      return result;
    };

    expect(status({ scopes: ['mail.read'] })).toEqual({
      text: 'needs re-link',
      className: 'frogbot-connections__status frogbot-connections__status--relink',
    });
    expect(status({ scopes: ['mail.labels', 'mail.read'] }).text).toBe('active');
    expect(status({ scopes: ['mail.read'], expiresAt: '2000-01-01T00:00:00Z' }).text).toBe(
      'expired',
    );
    expect(status({ scopes: [], status: 'revoked' }).text).toBe('revoked');
    expect(status({ scopes: [], method: 'secret' }).text).toBe('active');
  });

  it('renders without a FrogBot theme wrapper', () => {
    const { container } = render(<ConnectionsViewClient {...props} />);

    expect(container.querySelector('.frogbot-connections')).not.toBeNull();
    expect(container.querySelector('.fb-theme')).toBeNull();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('searches account metadata and disconnects through the configured prefix', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ docs: [] }));

    render(<ConnectionsViewClient {...props} />);
    fireEvent.change(screen.getByLabelText('Search connections'), { target: { value: 'missing' } });

    expect(screen.getByText('No connections match your search')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search connections'), {
      target: { value: 'work@example.com' },
    });

    expect(screen.getByText('Work')).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Options for Work' }), {
      key: 'ArrowDown',
    });

    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/custom-api/connections/connection%2F1',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );

    await waitFor(() => expect(screen.queryByText('Work')).toBeNull());

    expect(fetchMock).toHaveBeenCalledWith(
      '/custom-api/connections?limit=0&depth=0&sort=createdAt',
      expect.objectContaining({ cache: 'no-store' }),
    );
  });

  describe('several accounts', () => {
    const work = { ...row, isDefault: true };
    const home = {
      ...row,
      id: 'connection/2',
      isDefault: false,
      account: { label: 'Home', email: 'home@example.com' },
    };

    const key = {
      id: 'connection/3',
      piece: 'static',
      method: 'secret' as const,
      status: 'active' as const,
      isDefault: true,
    };

    const several = { ...props, initialConnections: [work, home, key] };
    let assign: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
    });

    const openMenu = async (name: string) => {
      fireEvent.keyDown(screen.getByRole('button', { name: `Options for ${name}` }), {
        key: 'ArrowDown',
      });

      return screen.findByRole('menu');
    };

    it('groups accounts by piece and badges the default only when there are several', () => {
      render(<ConnectionsViewClient {...several} />);

      const mail = screen.getByRole('region', { name: 'Mail' });
      const staticGroup = screen.getByRole('region', { name: 'Static' });

      expect(within(mail).getByText('2 accounts')).toBeTruthy();
      expect(within(mail).getAllByText('Default')).toHaveLength(1);
      expect(
        within(mail).getByText('Default').closest('.frogbot-connections__row')?.textContent,
      ).toContain('Work');
      expect(within(staticGroup).queryByText('Default')).toBeNull();
    });

    it('links another account from New Connection, the only add button', () => {
      render(<ConnectionsViewClient {...several} />);

      expect(screen.getAllByRole('button', { name: /^\+/ })).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
      fireEvent.click(screen.getByRole('button', { name: /Mail OAuth/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Continue with Mail' }));

      expect(assign).toHaveBeenCalledWith(
        `/custom-api/connections/mail/authorize?${new URLSearchParams({ returnTo: props.returnTo })}`,
      );
    });

    it('posts Set as default, which the default row does not offer', async () => {
      fetchMock
        .mockResolvedValueOnce(Response.json({ ...home, isDefault: true }))
        .mockReturnValueOnce(new Promise(() => undefined));

      render(<ConnectionsViewClient {...several} />);

      const menu = await openMenu('Work');

      expect(within(menu).queryByRole('menuitem', { name: 'Set as default' })).toBeNull();

      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

      fireEvent.click(
        within(await openMenu('Home')).getByRole('menuitem', { name: 'Set as default' }),
      );

      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(
          '/custom-api/connections/connection%2F2/default',
          expect.objectContaining({ method: 'POST' }),
        ),
      );

      expect(fetchMock).toHaveBeenCalledWith(
        '/custom-api/connections?limit=0&depth=0&sort=createdAt',
        expect.objectContaining({ cache: 'no-store' }),
      );
    });

    it('updates the list from the server after setting a default', async () => {
      fetchMock
        .mockResolvedValueOnce(Response.json({ ...home, isDefault: true }))
        .mockResolvedValueOnce(
          Response.json({
            docs: [{ ...work, isDefault: false }, { ...home, isDefault: true }, key],
          }),
        );

      render(<ConnectionsViewClient {...several} />);

      fireEvent.click(
        within(await openMenu('Home')).getByRole('menuitem', { name: 'Set as default' }),
      );

      await waitFor(() =>
        expect(
          screen.getByText('Default').closest('.frogbot-connections__row')?.textContent,
        ).toContain('Home'),
      );
    });

    it('reconnects an OAuth account onto its row', async () => {
      render(<ConnectionsViewClient {...several} />);
      fireEvent.click(within(await openMenu('Home')).getByRole('menuitem', { name: 'Reconnect' }));

      expect(assign).toHaveBeenCalledWith(
        `/custom-api/connections/mail/authorize?${new URLSearchParams({
          returnTo: props.returnTo,
          reconnect: 'connection/2',
        })}`,
      );
    });

    it('reconnects a key through the key form', async () => {
      render(<ConnectionsViewClient {...several} />);

      fireEvent.click(
        within(await openMenu('Static')).getByRole('menuitem', { name: 'Reconnect' }),
      );

      expect(await screen.findByRole('dialog')).toBeTruthy();
      expect(screen.getByText('Connect to Static')).toBeTruthy();
      expect(screen.getByLabelText('Credential')).toBeTruthy();
    });

    it('reconnects a key through OAuth once the service allows only OAuth', async () => {
      render(
        <ConnectionsViewClient
          {...props}
          pieces={[{ slug: 'mail', label: 'Mail', oauth: true }]}
          initialConnections={[{ ...row, method: 'secret' }]}
        />,
      );

      fireEvent.click(within(await openMenu('Work')).getByRole('menuitem', { name: 'Reconnect' }));

      const button = await screen.findByRole('button', { name: 'Continue with Mail' });

      expect(button).toHaveProperty('disabled', false);

      fireEvent.click(button);

      expect(assign).toHaveBeenCalledWith(
        `/custom-api/connections/mail/authorize?${new URLSearchParams({ returnTo: props.returnTo })}`,
      );
    });

    it('reconnects an OAuth account through the key form once the service takes only a key', async () => {
      render(
        <ConnectionsViewClient
          {...props}
          pieces={[{ slug: 'mail', label: 'Mail', oauth: false, secretSchema: { type: 'string' } }]}
        />,
      );

      fireEvent.click(within(await openMenu('Work')).getByRole('menuitem', { name: 'Reconnect' }));

      expect(assign).not.toHaveBeenCalled();
      expect(await screen.findByLabelText('Credential')).toBeTruthy();
    });

    it('shows an error and keeps the list when setting a default fails', async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      render(<ConnectionsViewClient {...several} />);

      fireEvent.click(
        within(await openMenu('Home')).getByRole('menuitem', { name: 'Set as default' }),
      );

      expect(await screen.findByRole('alert')).toHaveProperty(
        'textContent',
        expect.stringContaining('Could not set the default account.'),
      );
      expect(
        screen.getByText('Default').closest('.frogbot-connections__row')?.textContent,
      ).toContain('Work');
    });
  });

  it('uses one searchable modal, switches methods and posts raw masked credentials', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: 2 }))
      .mockResolvedValueOnce(Response.json({ docs: [row] }));

    render(<ConnectionsViewClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    fireEvent.change(screen.getByLabelText('Search integrations'), { target: { value: 'mail' } });

    expect(screen.queryByRole('button', { name: /^Static/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Mail OAuth/ }));

    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Continue with Mail' })).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'Static credentials' }));
    const credential = screen.getByLabelText('Credential');

    expect(credential.getAttribute('type')).toBe('password');

    fireEvent.change(credential, { target: { value: 'raw-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/custom-api/connections/mail',
        expect.objectContaining({ method: 'POST', body: '"raw-secret"' }),
      ),
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("names the OAuth method with the piece's label in the picker, form, button and row", () => {
    const labelled = pieces.map((piece) =>
      piece.slug === 'mail' ? { ...piece, oauthLabel: 'ChatGPT' } : piece,
    );

    render(<ConnectionsViewClient {...props} pieces={labelled} />);

    const listed = screen.getByText('Work').closest('.frogbot-connections__row') as HTMLElement;

    expect(within(listed).getByText('ChatGPT')).toBeTruthy();
    expect(within(listed).queryByText('OAuth')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    fireEvent.click(screen.getByRole('button', { name: /Mail ChatGPT · Static credentials/ }));

    expect(screen.getByRole('radio', { name: 'ChatGPT' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'OAuth' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue with ChatGPT' })).toBeTruthy();
  });

  it('keeps failed forms open and clears credentials when returning to the picker', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 400 }));
    render(<ConnectionsViewClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    fireEvent.click(screen.getByRole('button', { name: /^Static Static credentials/ }));
    fireEvent.change(screen.getByLabelText('Credential'), { target: { value: 'bad-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'These credentials were not accepted. Check the values and try again.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: /^Static Static credentials/ }));

    expect(screen.getByLabelText('Credential')).toHaveProperty('value', '');
  });

  it.each([
    [400, 'Invalid credentials: token is required (expected string).'],
    [422, "OpenAI didn't accept this key."],
    [502, "Couldn't reach OpenAI to check this key. Try again."],
  ])("shows the server's message when the link answers %i", async (status, message) => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ errors: [{ message, data: { code: 'x' } }] }, { status }),
    );

    render(<ConnectionsViewClient {...props} />);
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    fireEvent.click(screen.getByRole('button', { name: /^Static Static credentials/ }));
    fireEvent.change(screen.getByLabelText('Credential'), { target: { value: 'sk-bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', message);
  });

  it('recovers from an initial loading error', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ docs: [row] }));

    render(
      <ConnectionsViewClient
        {...props}
        initialConnections={[]}
        initialError="Could not load your linked accounts."
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.getByRole('status').textContent).toContain('Loading connections');

    await screen.findByText('Work');

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('distinguishes optional omission from explicit null and renders typed choices', async () => {
    const schema = projectConnectionSchema({
      type: 'object',
      required: ['port'],
      properties: {
        token: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        port: { type: 'integer', enum: [80, 443] },
      },
    });

    fetchMock
      .mockResolvedValueOnce(Response.json({ id: 3 }))
      .mockResolvedValueOnce(Response.json({ docs: [] }));

    render(<ConnectionsViewClient {...props} pieces={[{ ...pieces[1], secretSchema: schema }]} />);
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    fireEvent.click(screen.getByRole('button', { name: /^Static Static credentials/ }));

    expect(screen.getByRole('combobox', { name: 'token value mode' }).textContent).toBe(
      'Not provided',
    );

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'token value mode' }), {
      key: 'ArrowDown',
    });

    fireEvent.click(await screen.findByRole('option', { name: 'Null' }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'port' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: '443' }));
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/custom-api/connections/static',
        expect.objectContaining({ body: JSON.stringify({ token: null, port: 443 }) }),
      ),
    );
  });

  it('edits arrays of nested objects, booleans and numbers without a JSON textarea', async () => {
    const schema = projectConnectionSchema({
      type: 'object',
      required: ['accounts'],
      properties: {
        accounts: {
          type: 'array',
          items: {
            type: 'object',
            required: ['token', 'port', 'enabled'],
            properties: {
              token: { type: 'string' },
              port: { type: 'integer' },
              enabled: { type: 'boolean' },
            },
          },
        },
      },
    });

    fetchMock
      .mockResolvedValueOnce(Response.json({ id: 3 }))
      .mockResolvedValueOnce(Response.json({ docs: [] }));

    render(<ConnectionsViewClient {...props} pieces={[{ ...pieces[1], secretSchema: schema }]} />);
    fireEvent.click(screen.getByRole('button', { name: '+ New Connection' }));
    fireEvent.click(screen.getByRole('button', { name: /^Static Static credentials/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    fireEvent.change(screen.getByLabelText('token'), { target: { value: 'nested-secret' } });
    fireEvent.change(screen.getByLabelText('port'), { target: { value: '443' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'enabled' }));

    expect(within(screen.getByRole('dialog')).queryByRole('textbox')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/custom-api/connections/static',
        expect.objectContaining({
          body: JSON.stringify({
            accounts: [{ token: 'nested-secret', port: 443, enabled: true }],
          }),
        }),
      ),
    );
  });
});

describe('connection input schemas', () => {
  it('preserves omission, null, false, empty strings and arrays as distinct raw values', () => {
    const field = projectConnectionSchema({
      type: 'object',
      required: ['nested', 'items'],
      properties: {
        optional: { type: 'number' },
        nested: {
          type: 'object',
          required: ['nullable', 'enabled', 'empty'],
          properties: {
            nullable: { anyOf: [{ type: 'string' }, { type: 'null' }] },
            enabled: { type: 'boolean' },
            empty: { type: 'string' },
          },
        },
        items: { type: 'array', items: { anyOf: [{ type: 'number' }, { type: 'null' }] } },
      },
    });

    expect(initialConnectionValue(field)).toEqual({
      nested: { nullable: '', enabled: false, empty: '' },
      items: [],
    });
    expect(
      connectionInput({
        field,
        value: { nested: { nullable: null, enabled: false, empty: '' }, items: ['1.5', null] },
      }),
    ).toEqual({ nested: { nullable: null, enabled: false, empty: '' }, items: [1.5, null] });
    expect(() => connectionInput({ field: { type: 'number' }, value: '' })).toThrow('valid number');
    expect(() => connectionInput({ field: { type: 'integer' }, value: '1.5' })).toThrow(
      'valid integer',
    );
  });
});

describe('app accounts', () => {
  const slots: ConnectionSlot[] = [
    { app: 'teamMailbox', piece: pieces[0] },
    {
      app: 'billing',
      piece: pieces[1],
      connection: {
        id: 9,
        piece: 'static',
        method: 'secret',
        status: 'active',
        account: { label: 'Billing key' },
      },
    },
  ];

  it('projects declared slots with their rows and no credentials', async () => {
    const slotRows = vi.fn().mockResolvedValue([
      { ...row, id: 9, piece: 'static', app: 'billing', credential: 'ciphertext', owner: null },
      { ...row, id: 10, piece: 'static', app: 'removed', credential: 'ciphertext' },
    ]);

    const req = {
      user: { id: 1 },
      frogbot: {
        config: {
          connections: {
            enabled: true,
            entries: {},
            apps: {
              teamMailbox: { mail: { piece: { piece: 'mail' }, oauth: true, secret: false } },
              billing: {
                static: {
                  piece: { piece: 'static' },
                  oauth: false,
                  secret: true,
                  secretSchema: { type: 'string', default: 'credential-default' },
                },
              },
            },
          },
        },
        connections: { list: vi.fn().mockResolvedValue([]), slots: slotRows },
      },
    };

    const view = await ConnectionsView({
      initPageResult: { req },
      payload: { config: { routes: { api: '/custom-api', admin: '/control' } } },
    } as never);

    expect(slotRows).toHaveBeenCalledWith({ req });
    expect(view?.props.slots).toEqual([
      { app: 'teamMailbox', piece: expect.objectContaining({ slug: 'mail' }) },
      {
        app: 'billing',
        piece: expect.objectContaining({ slug: 'static' }),
        connection: expect.objectContaining({ id: 9, piece: 'static' }),
      },
    ]);
    expect(JSON.stringify(view?.props)).not.toContain('ciphertext');
    expect(JSON.stringify(view?.props)).not.toContain('credential-default');
  });

  it('hides the section when the config declares no slots', async () => {
    const req = {
      user: { id: 1 },
      frogbot: {
        config: { connections: { enabled: true, entries: {}, apps: {} } },
        connections: { list: vi.fn().mockResolvedValue([]), slots: vi.fn() },
      },
    };

    const view = await ConnectionsView({
      initPageResult: { req },
      payload: { config: { routes: { api: '/custom-api', admin: '/control' } } },
    } as never);

    expect(view?.props.slots).toEqual([]);
    expect(req.frogbot.connections.slots).not.toHaveBeenCalled();

    render(view);

    expect(screen.queryByRole('heading', { name: 'App accounts' })).toBeNull();
  });

  it.each([
    {
      own: 'with entries of their own',
      entries: { mail: { piece: { piece: 'mail' }, oauth: true } },
    },
    { own: 'with only app entries', entries: {} },
  ])("shows an error when the app's accounts can not be read, $own", async ({ entries }) => {
    const req = {
      user: { id: 1 },
      frogbot: {
        config: {
          connections: {
            enabled: true,
            entries,
            apps: { teamMailbox: { mail: { piece: { piece: 'mail' }, oauth: true } } },
          },
        },
        connections: {
          list: vi.fn().mockResolvedValue(Object.keys(entries).length ? [row] : []),
          slots: vi.fn().mockRejectedValue(new Error('database is locked')),
        },
        logger: { error: vi.fn() },
      },
    };

    const view = await ConnectionsView({
      initPageResult: { req },
      payload: { config: { routes: { api: '/custom-api', admin: '/control' } } },
    } as never);

    render(view as never);

    expect(req.frogbot.logger.error).toHaveBeenCalledWith(
      { err: new Error('database is locked') },
      expect.any(String),
    );

    const section = screen.getByRole('region', { name: 'App accounts' });

    expect(within(section).getByRole('alert').textContent).toBe(
      "Could not load the app's accounts. Reload the page to try again.",
    );
    expect(within(section).queryByText('not linked')).toBeNull();
    expect(screen.queryAllByText('Work')).toHaveLength(Object.keys(entries).length);
    expect(screen.queryAllByLabelText('Search connections')).toHaveLength(
      Object.keys(entries).length,
    );
  });

  it('lists slots under the user accounts with their status', () => {
    render(<ConnectionsViewClient {...props} slots={slots} />);

    const section = screen.getByRole('region', { name: 'App accounts' });

    expect(screen.getByText('Work')).toBeTruthy();
    expect(within(section).getByText('not linked')).toBeTruthy();
    expect(within(section).getByText('teamMailbox · Mail')).toBeTruthy();
    expect(within(section).getByText('Billing key')).toBeTruthy();
    expect(within(section).getByText('active')).toBeTruthy();
  });

  it('shows only the App section when every entry is a slot', () => {
    render(<ConnectionsViewClient {...props} pieces={[]} initialConnections={[]} slots={slots} />);

    expect(screen.queryByLabelText('Search connections')).toBeNull();
    expect(screen.getByRole('region', { name: 'App accounts' })).toBeTruthy();
  });

  it('starts a slot OAuth link at the slot path', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });

    render(<ConnectionsViewClient {...props} slots={slots} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link teamMailbox' }));

    expect(screen.getByRole('heading', { name: 'Link teamMailbox to Mail' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Mail' }));

    expect(assign).toHaveBeenCalledWith(
      `/custom-api/connections/app/teamMailbox/mail/authorize?${new URLSearchParams({ returnTo: props.returnTo })}`,
    );
  });

  it('links a slot with static credentials and shows it linked', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ id: 11, piece: 'mail', method: 'secret', status: 'active', scopes: [] }),
    );

    render(<ConnectionsViewClient {...props} slots={slots} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link teamMailbox' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Static credentials' }));
    fireEvent.change(screen.getByLabelText('Credential'), { target: { value: 'team-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(fetchMock).toHaveBeenCalledWith(
      '/custom-api/connections/app/teamMailbox/mail',
      expect.objectContaining({ method: 'POST', body: '"team-key"' }),
    );

    const section = screen.getByRole('region', { name: 'App accounts' });

    expect(within(section).queryByText('not linked')).toBeNull();
    expect(within(section).getAllByText('active')).toHaveLength(2);
  });

  it('reconnects and disconnects a linked slot', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    render(<ConnectionsViewClient {...props} slots={slots} />);
    const options = screen.getByRole('button', { name: 'Options for billing' });

    fireEvent.keyDown(options, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Reconnect' }));

    expect(screen.getByRole('heading', { name: 'Link billing to Static' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.keyDown(screen.getByRole('button', { name: 'Options for billing' }), {
      key: 'ArrowDown',
    });

    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/custom-api/connections/app/billing/static',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );

    const section = screen.getByRole('region', { name: 'App accounts' });

    await waitFor(() => expect(within(section).getAllByText('not linked')).toHaveLength(2));
  });
});
