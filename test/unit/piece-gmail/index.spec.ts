import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

vi.mock(
  '@frogbotai/piece-google',
  () => import('../../../packages/pieces/piece-google/src/index.js'),
);

import { oauthScopes } from '../../../packages/frogbot/src/connections/oauth/scopes.js';
import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createGmailClient } from '../../../packages/pieces/piece-gmail/src/client.js';
import { createGmail, gmailScopes } from '../../../packages/pieces/piece-gmail/src/index.js';

const auth = { accessToken: 'google-test' };
const key = {};
const findByID = vi.fn();
const create = vi.fn();
const storageHandler = (_req: unknown, { doc }: { doc: { id: string } }) =>
  doc.id === 'file' ? new Response('attachment data') : undefined;

const mockReq: Record<string, unknown> = {
  headers: new Headers(),
  signal: undefined,
  url: 'https://app.test/api',
  user: null,
  frogbot: {
    config: {
      files: { slug: 'files' },
      _internal: {
        payloadConfig: Promise.resolve({
          serverURL: 'https://app.test',
          collections: [{ slug: 'files', upload: { handlers: [storageHandler] } }],
        }),
      },
    },
    create,
    findByID,
    createRequest: () => Promise.resolve(mockReq),
    connections: { resolvePieceCredential: vi.fn().mockResolvedValue({ auth, key }) },
  },
};

const req = mockReq as never;

const reqWithoutFiles = {
  ...mockReq,
  frogbot: {
    ...(mockReq.frogbot as object),
    config: { _internal: { payloadConfig: Promise.resolve({ serverURL: 'https://app.test' }) } },
  },
} as never;

function response(data: unknown, config: unknown) {
  return { data, config, headers: new Headers(), status: 200, statusText: 'OK' };
}

async function fixture(request = req) {
  const gmail = createGmail({ auth });
  const client = await gmail.client({ req: request });
  const route = (config: any) => {
    const url = String(config.url);
    if (url.endsWith('/profile')) return response({ emailAddress: 'user@example.com' }, config);
    if (url.includes('/messages/original/attachments/attachment')) {
      return response({ data: Buffer.from('downloaded').toString('base64') }, config);
    }

    if (url.includes('/messages/original')) {
      return response(
        {
          id: 'original',
          threadId: 'thread',
          payload: {
            headers: [
              { name: 'From', value: 'sender@example.com' },
              { name: 'To', value: 'user@example.com' },
              { name: 'Cc', value: 'copy@example.com' },
              { name: 'Subject', value: 'Hello' },
              { name: 'Message-ID', value: '<message@example.com>' },
            ],
            parts: [
              {
                filename: 'download.txt',
                mimeType: 'text/plain',
                body: { attachmentId: 'attachment' },
              },
            ],
          },
        },
        config,
      );
    }

    if (url.endsWith('/messages') && config.method === 'GET') {
      return response({ messages: [{ id: 'found', threadId: 'thread' }] }, config);
    }

    if (url.includes('/messages/found')) {
      return response({ id: 'found', threadId: 'thread', snippet: 'Result' }, config);
    }

    if (url.endsWith('/messages/send')) {
      return response({ id: 'sent', threadId: config.data?.threadId ?? 'thread' }, config);
    }

    if (url.endsWith('/drafts')) {
      return response(
        { message: { id: 'draft', threadId: config.data?.message?.threadId ?? 'thread' } },
        config,
      );
    }

    return response({ ok: true }, config);
  };

  const transport = vi.fn((config: any) => Promise.resolve(route(config)));
  (client.context._options.auth as any).transporter = { request: transport };

  return { gmail, client, transport };
}

beforeEach(() => {
  vi.clearAllMocks();

  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(null, { status: 403 }))),
  );

  findByID.mockResolvedValue({
    id: 'file',
    url: '/api/files/file/document.txt',
    filename: 'document.txt',
    mimeType: 'text/plain',
  });

  create.mockResolvedValue({ id: 'uploaded', url: '/api/files/uploaded/download.txt' });
});

describe('gmail', () => {
  it('declares Google OAuth with the Gmail scopes', () => {
    const definition = pieceFactoryDefinition(createGmail);

    expect(definition.oauth).toMatchObject({
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      params: { access_type: 'offline', prompt: 'consent' },
    });
    expect(oauthScopes(createGmail())).toEqual([
      'openid',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
      gmailScopes['gmail.send'],
      gmailScopes['gmail.readonly'],
      gmailScopes['gmail.compose'],
    ]);
    expect(
      definition.oauth?.toAuth?.({ tokens: { access_token: 'access', refresh_token: 'refresh' } }),
    ).toEqual({ accessToken: 'access' });
  });

  it('maps send and file attachments to Gmail MIME transport', async () => {
    const { gmail, transport } = await fixture();

    await gmail.send({
      input: {
        to: ['to@example.com'],
        cc: ['cc@example.com'],
        subject: 'Subject',
        body: 'Body',
        attachments: [{ fileId: 'file' }],
      },
      req,
    });

    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', id: 'file', overrideAccess: false }),
    );

    const call = transport.mock.calls.find(([config]) =>
      String(config.url).endsWith('/messages/send'),
    )?.[0];

    expect(call).toBeDefined();
    expect(call.data).toMatchObject({ raw: expect.any(String) });

    const raw = Buffer.from(
      call.data.raw.replaceAll('-', '+').replaceAll('_', '/'),
      'base64',
    ).toString();

    expect(raw).toContain('To: to@example.com');
    expect(raw).toContain('filename="document.txt"');
    expect(raw).toContain(Buffer.from('attachment data').toString('base64'));
  });

  it('maps replies and draft replies to their SDK endpoints', async () => {
    const { gmail, transport } = await fixture();

    await gmail.replyToEmail({
      input: { messageId: 'original', replyType: 'replyAll', body: 'Reply' },
      req,
    });

    await gmail.createDraftReply({ input: { messageId: 'original', body: 'Draft' }, req });

    expect(
      transport.mock.calls.some(([config]) => String(config.url).endsWith('/messages/send')),
    ).toBe(true);
    expect(transport.mock.calls.some(([config]) => String(config.url).endsWith('/drafts'))).toBe(
      true,
    );
  });

  it('maps get, search, and custom API calls', async () => {
    const { gmail } = await fixture();

    await expect(gmail.getEmail({ input: { messageId: 'original' }, req })).resolves.toMatchObject({
      id: 'original',
      attachments: [
        {
          id: 'uploaded',
          filename: 'download.txt',
          mimeType: 'text/plain',
          size: 10,
          url: '/api/files/uploaded/download.txt',
        },
      ],
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'files',
        file: expect.objectContaining({ name: 'download.txt', mimetype: 'text/plain' }),
        overrideAccess: false,
      }),
    );
    await expect(
      gmail.searchEmails({
        input: { from: 'sender@example.com', subject: 'Hello', maxResults: 5 },
        req,
      }),
    ).resolves.toEqual([expect.objectContaining({ id: 'found' })]);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: 'Label_1', name: 'Work' }), {
        headers: { 'content-type': 'application/json' },
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    await expect(
      gmail.customApiCall({
        input: {
          method: 'POST',
          path: '/users/me/labels',
          query: { view: 'full' },
          body: { name: 'Work' },
        },
        req,
      }),
    ).resolves.toEqual({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: { id: 'Label_1', name: 'Work' },
    });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];

    expect(String(url)).toBe('https://gmail.googleapis.com/gmail/v1/users/me/labels?view=full');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer google-test');
    expect(init.body).toBe(JSON.stringify({ name: 'Work' }));
  });

  it('getEmail returns a full message without attachments when no files collection exists', async () => {
    const { gmail } = await fixture(reqWithoutFiles);

    const email = await gmail.getEmail({ input: { messageId: 'found' }, req: reqWithoutFiles });

    expect(email).toEqual({ id: 'found', threadId: 'thread', snippet: 'Result', attachments: [] });
    expect(create).not.toHaveBeenCalled();
  });

  it('getEmail rejects with the shared message when a message has attachments and no files collection exists', async () => {
    const { gmail } = await fixture(reqWithoutFiles);

    await expect(
      gmail.getEmail({ input: { messageId: 'original' }, req: reqWithoutFiles }),
    ).rejects.toThrow(
      '[frogbot] Gmail requires a files collection. Add an upload collection with `file: true`.',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('resolves verified identity through the shared Google userinfo recipe', async () => {
    const { client } = await fixture();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          sub: 'google-user',
          email: 'user@example.com',
          email_verified: true,
        }),
      ),
    );

    await expect(
      pieceFactoryDefinition(createGmail).oauth?.account?.({
        tokens: { access_token: 'access' },
        client,
        req,
      }),
    ).resolves.toEqual({
      id: 'google-user',
      label: 'user@example.com',
      email: 'user@example.com',
    });
  });

  it('polls directly with the previous cursor and returns a replacement cursor', async () => {
    const { gmail, client, transport } = await fixture();
    const trigger = gmail.triggers.newEmail;
    const result = await trigger.run({
      client,
      input: trigger.input.parse({ from: 'sender@example.com' }),
      cursor: 1_700_000_000_000,
      options: {},
      req,
    });

    expect(result.events).toEqual([expect.objectContaining({ id: 'found' })]);
    expect(typeof result.cursor).toBe('number');

    const call = transport.mock.calls.find(([config]) => String(config.url).endsWith('/messages'));

    expect(call?.[0].params.q).toBe('from:sender@example.com after:1700000000');
  });

  it('saves the attachments of polled emails as trusted, because a poll has no signed-in user', async () => {
    const { gmail, client, transport } = await fixture();
    const trigger = gmail.triggers.newEmail;

    transport.mockImplementationOnce((config) =>
      Promise.resolve(response({ messages: [{ id: 'original' }] }, config)),
    );

    const { events } = await trigger.run({
      client,
      input: trigger.input.parse({}),
      cursor: 1_700_000_000_000,
      options: {},
      req,
    });

    expect(events).toEqual([expect.objectContaining({ id: 'original' })]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'files', overrideAccess: true }),
    );
  });

  it("rejects with Google's own refusal instead of trying to refresh the token", async () => {
    const client = createGmailClient({ auth: { ...auth, refreshToken: 'refresh-test' } });
    const requests: string[] = [];

    const network = vi.fn<typeof fetch>((url) => {
      requests.push(new URL(url instanceof Request ? url.url : String(url)).hostname);

      return Promise.resolve(
        requests.at(-1) === 'oauth2.googleapis.com'
          ? Response.json({ error: 'invalid_request' }, { status: 400 })
          : Response.json(
              {
                error: {
                  code: 403,
                  message: 'Insufficient Permission',
                  errors: [{ reason: 'insufficientPermissions' }],
                },
              },
              { status: 403 },
            ),
      );
    });

    (client.context._options.auth as any).transporter.defaults.fetchImplementation = network;

    await expect(client.users.messages.get({ userId: 'me', id: 'found' })).rejects.toMatchObject({
      status: 403,
      message: 'Insufficient Permission',
    });
    expect(requests).toEqual(['gmail.googleapis.com']);
  });

  it('records a baseline cursor with no Gmail call or upload when there is no cursor', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);

    const { gmail, client, transport } = await fixture();
    const trigger = gmail.triggers.newEmail;

    await expect(
      trigger.run({ client, input: trigger.input.parse({}), options: {}, req }),
    ).resolves.toEqual({ events: [], cursor: 1_700_000_000_000 });
    expect(transport).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();

    vi.mocked(Date.now).mockRestore();
  });
});
