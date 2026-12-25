import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { FrogBotRequest } from 'frogbot/pieces';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { pieceInstanceRuntime } from '../../../packages/frogbot/src/pieces/definePiece.js';
import type { FrogBotRequest as CoreRequest } from '../../../packages/frogbot/src/types/request.js';
import { createSlackClient } from '../../../packages/pieces/piece-slack/src/client.js';
import { getFile, uploadFile } from '../../../packages/pieces/piece-slack/src/fileActions.js';
import { createSlack } from '../../../packages/pieces/piece-slack/src/index.js';
import { channelOptions } from '../../../packages/pieces/piece-slack/src/options.js';
import {
  channelCommandCreated,
  channelMentionCreated,
  channelMessageCreated,
  directCommandCreated,
  directMentionCreated,
  directMessageCreated,
  messageCreated,
  modalInteraction,
} from '../../../packages/pieces/piece-slack/src/triggers.js';
import { listUsers } from '../../../packages/pieces/piece-slack/src/users.js';
import {
  parseSlackWebhook,
  verifySlackWebhook,
} from '../../../packages/pieces/piece-slack/src/webhook.js';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

const signingSecret = 'slack-signing-secret';
const now = 1_789_200_000_000;

function signedHttpRequest(body: string, timestamp = Math.floor(now / 1000)): Request {
  const signature = `v0=${createHmac('sha256', signingSecret)
    .update(`v0:${timestamp}:${body}`)
    .digest('hex')}`;

  return new Request('https://example.com/hooks/slack', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-slack-request-timestamp': String(timestamp),
      'x-slack-signature': signature,
    },
    body,
  });
}

function pieceRequest(request: Request): FrogBotRequest {
  return request as FrogBotRequest;
}

function coreRequest(request: Request): CoreRequest {
  return request as CoreRequest;
}

function signedRequest(body: string, timestamp?: number): FrogBotRequest {
  return pieceRequest(signedHttpRequest(body, timestamp));
}

function messageRequest(event: Record<string, unknown>): FrogBotRequest {
  const req = signedRequest('{}');

  req.data = { team_id: 'T1', event: { type: 'message', user: 'U1', ...event } };

  return req;
}

function uploadResponse(url: string): Response {
  if (url === 'https://files.slack.com/upload/test') return new Response('ok');
  if (url.endsWith('/files.getUploadURLExternal')) {
    return Response.json({
      ok: true,
      upload_url: 'https://files.slack.com/upload/test',
      file_id: 'F1',
    });
  }

  return Response.json({ ok: true, files: [{ id: 'F1' }] });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Slack native piece', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  it('maps OAuth v2 tokens and accounts', async () => {
    const definition = pieceInstanceRuntime(createSlack()).definition;

    expect(definition.oauth?.authorizationUrl).toBe('https://slack.com/oauth/v2/authorize');
    expect(definition.oauth?.tokenUrl).toBe('https://slack.com/api/oauth.v2.access');
    expect(
      definition.oauth?.toAuth?.({
        tokens: {
          access_token: 'xoxb-bot',
          authed_user: { access_token: 'xoxp-user' },
          team: { id: 'T1' },
        },
      }),
    ).toEqual({ botToken: 'xoxb-bot', userToken: 'xoxp-user', teamId: 'T1' });
    await expect(
      definition.oauth?.account?.({
        tokens: { access_token: 'xoxb-bot' },
        client: { request: vi.fn().mockResolvedValue({ ok: true, team_id: 'T1', team: 'Frogs' }) },
        req: {} as CoreRequest,
      }),
    ).resolves.toEqual({ id: 'T1', label: 'Frogs' });
  });

  it('creates the Slack channel adapter from bot credentials', () => {
    const definition = pieceInstanceRuntime(
      createSlack({
        auth: { botToken: 'xoxb-test' },
        signingSecret,
      }),
    ).definition;

    const adapter = definition.channel?.adapter({
      auth: { botToken: 'xoxb-test' },
      options: { signingSecret },
    });

    expect(adapter?.name).toBe('slack');
  });

  it('requires the signing secret used by shared ingress even when an environment fallback exists', () => {
    vi.stubEnv('SLACK_SIGNING_SECRET', 'environment-secret');

    onTestFinished(() => {
      vi.unstubAllEnvs();
    });

    const definition = pieceInstanceRuntime(createSlack()).definition;

    expect(() =>
      definition.channel?.adapter({ auth: { botToken: 'xoxb-test' }, options: {} }),
    ).toThrow('signingSecret');
  });

  it('ships a channel manifest templated by the piece instance slug', async () => {
    const manifest = await readFile(
      new URL('../../../packages/pieces/piece-slack/slack-manifest.yaml', import.meta.url),
      'utf8',
    );

    expect(manifest).toContain(
      "request_url: '{{FROGBOT_URL}}/api/webhooks/{{SLACK_INSTANCE_SLUG}}'",
    );
    expect(manifest).toContain('- users:read\n');
    expect(manifest).toContain('- users:read.email\n');
  });

  it('matches Slack authors to FrogBot users by profile email', async () => {
    const user = { id: 'user-1', email: 'frog@example.com' };
    const find = vi.fn().mockResolvedValue({ docs: [user] });
    const definition = pieceInstanceRuntime(createSlack()).definition;

    const identity = await definition.channel?.identity({
      author: { userId: 'U1' } as never,
      client: {
        request: vi.fn().mockResolvedValue({
          ok: true,
          user: { profile: { email: ' Frog@Example.com ' } },
        }),
      },
      req: {
        frogbot: {
          config: {
            _internal: { payloadConfig: Promise.resolve({ admin: { user: 'members' } }) },
          },
          find,
        },
      } as unknown as CoreRequest,
    });

    expect(identity).toEqual({ ...user, collection: 'members' });
    expect(find).toHaveBeenCalledWith({
      collection: 'members',
      where: { email: { equals: 'frog@example.com' } },
      limit: 1,
      overrideAccess: true,
      req: expect.any(Object),
    });
  });

  it('keeps Slack authors anonymous when Slack has no email or FrogBot has no match', async () => {
    const definition = pieceInstanceRuntime(createSlack()).definition;
    const find = vi.fn().mockResolvedValue({ docs: [] });
    const req = {
      frogbot: {
        config: {
          _internal: { payloadConfig: Promise.resolve({ admin: { user: 'users' } }) },
        },
        find,
      },
    } as unknown as CoreRequest;

    await expect(
      definition.channel?.identity({
        author: { userId: 'U1' } as never,
        client: {
          request: vi.fn().mockResolvedValue({ ok: true, user: { profile: {} } }),
        },
        req,
      }),
    ).resolves.toBeNull();
    expect(find).not.toHaveBeenCalled();

    await expect(
      definition.channel?.identity({
        author: { userId: 'U1' } as never,
        client: {
          request: vi.fn().mockResolvedValue({
            ok: true,
            user: { profile: { email: 'unknown@example.com' } },
          }),
        },
        req,
      }),
    ).resolves.toBeNull();
  });

  it('propagates Slack identity lookup failures instead of granting anonymous access', async () => {
    const error = new Error('Slack API request failed: missing_scope');
    const definition = pieceInstanceRuntime(createSlack()).definition;

    await expect(
      definition.channel?.identity({
        author: { userId: 'U1' } as never,
        client: { request: vi.fn().mockRejectedValue(error) },
        req: {} as CoreRequest,
      }),
    ).rejects.toBe(error);
  });

  it('uses the stored token and validates Slack responses', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ok: true, channel: 'C1' }))
      .mockResolvedValueOnce(Response.json({ ok: false, error: 'not_in_channel' }));

    vi.stubGlobal('fetch', fetch);
    const client = createSlackClient({ auth: { botToken: 'xoxb-test' } });

    await expect(client.request('chat.postMessage', { channel: 'C1' })).resolves.toMatchObject({
      ok: true,
    });
    expect(new Headers(fetch.mock.calls[0][1].headers).get('authorization')).toBe(
      'Bearer xoxb-test',
    );
    await expect(client.request('chat.postMessage')).rejects.toThrow('not_in_channel');
  });

  it('asks Slack for pages of 1,000 users and channels', async () => {
    const fetch = vi.fn((_url: URL, _init: RequestInit) =>
      Promise.resolve(Response.json({ ok: true })),
    );

    vi.stubGlobal('fetch', fetch);
    const client = createSlackClient({ auth: { botToken: 'xoxb-test' } });

    await listUsers.run({
      client,
      input: { includeBots: false, includeDisabled: false },
      options: {},
      overrideAccess: false,
      instanceSlug: 'slack',
      req: signedRequest('{}'),
    });

    await channelOptions({ client });

    const limits = fetch.mock.calls.map(([url, init]) => [
      url.pathname,
      JSON.parse(String(init.body)).limit,
    ]);

    expect(limits).toEqual([
      ['/api/users.list', 1000],
      ['/api/conversations.list', 1000],
    ]);
  });

  it('calls Slack Web API methods with the bot token and throws on ok: false', async () => {
    const auth = { botToken: 'xoxb-test' };
    const piece = createSlack({ auth });
    const req = {
      headers: new Headers(),
      user: null,
      frogbot: {
        connections: { resolvePieceCredential: () => Promise.resolve({ auth, key: piece }) },
      },
    } as unknown as FrogBotRequest;

    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ok: true, team_id: 'T1' }))
      .mockResolvedValueOnce(Response.json({ ok: false, error: 'invalid_auth' }));

    vi.stubGlobal('fetch', fetch);

    await expect(
      piece.customApiCall({
        input: { method: 'POST', path: 'auth.test', body: { channel: 'C1' } },
        req,
      }),
    ).resolves.toMatchObject({ status: 200, body: { ok: true, team_id: 'T1' } });

    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];

    expect(String(url)).toBe('https://slack.com/api/auth.test');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer xoxb-test');
    expect(init.body).toBe('{"channel":"C1"}');

    await expect(
      piece.customApiCall({ input: { method: 'GET', path: 'auth.test' }, req }),
    ).rejects.toThrow('Slack API error: invalid_auth');

    await expect(
      piece.customApiCall({ input: { method: 'GET', path: 'admin/users.list' }, req }),
    ).rejects.toThrow("Slack custom API path '/admin/users.list' is not allowed.");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads a local file from storage and completes Slack external upload', async () => {
    const fetch = vi.fn((value: URL | RequestInfo) =>
      Promise.resolve(uploadResponse(String(value))),
    );

    vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    const req = {
      headers: new Headers({ authorization: 'Bearer local' }),
      signal,
      url: 'https://example.com/action',
      frogbot: {
        config: {
          files: { slug: 'files' },
          _internal: {
            payloadConfig: Promise.resolve({
              serverURL: 'https://example.com',
              collections: [
                {
                  slug: 'files',
                  upload: {
                    handlers: [
                      (_req: unknown, { doc }: { doc: { id: string } }) =>
                        doc.id === 'local-file' ? new Response('file contents') : undefined,
                    ],
                  },
                },
              ],
            }),
          },
        },
        findByID: vi.fn().mockResolvedValue({
          id: 'local-file',
          url: '/files/test',
          filename: 'test.txt',
        }),
        createRequest: () => Promise.resolve(req),
      },
    } as unknown as FrogBotRequest;

    await expect(
      uploadFile.run({
        client: createSlackClient({ auth: { botToken: 'xoxb-test' } }),
        input: { file: { fileId: 'local-file' } },
        options: {},
        overrideAccess: false,
        req,
        signal,
        instanceSlug: 'slack',
      }),
    ).resolves.toMatchObject({ ok: true });

    const sent = fetch.mock.calls.find(
      ([url]) => String(url) === 'https://files.slack.com/upload/test',
    ) as [URL, RequestInit] | undefined;

    expect(await new Response(sent?.[1].body).text()).toBe('file contents');
    expect(fetch).toHaveBeenCalledWith(
      new URL('https://files.slack.com/upload/test'),
      expect.objectContaining({ redirect: 'error', signal }),
    );
  });

  it('persists downloaded Slack files with response metadata and request access', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'saved', url: '/files/saved' });
    const signal = new AbortController().signal;
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          file: {
            id: 'F1',
            name: 'report.pdf',
            url_private_download: 'https://files.slack.com/files/report.pdf',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response('pdf bytes', {
          headers: { 'content-type': 'application/pdf; charset=binary' },
        }),
      );

    vi.stubGlobal('fetch', fetch);
    const req = {
      headers: new Headers(),
      signal,
      frogbot: { config: { files: { slug: 'files' } }, create },
    } as unknown as FrogBotRequest;

    const result = await getFile.run({
      client: createSlackClient({ auth: { botToken: 'xoxb-test' } }),
      input: { fileId: 'F1' },
      options: {},
      req,
      signal,
      overrideAccess: true,
      instanceSlug: 'slack',
    });

    expect(create).toHaveBeenCalledWith({
      collection: 'files',
      data: {},
      file: {
        data: Buffer.from('pdf bytes'),
        name: 'report.pdf',
        mimetype: 'application/pdf',
        size: 9,
      },
      req,
      overrideAccess: true,
    });
    expect(result.data).toEqual({
      id: 'saved',
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      size: 9,
      url: '/files/saved',
    });
    expect(fetch).toHaveBeenLastCalledWith(
      new URL('https://files.slack.com/files/report.pdf'),
      expect.objectContaining({ redirect: 'error', signal }),
    );
  });

  it('downloads nothing without a files collection to save to', async () => {
    const fetch = vi.fn();

    vi.stubGlobal('fetch', fetch);

    await expect(
      getFile.run({
        client: createSlackClient({ auth: { botToken: 'xoxb-test' } }),
        input: { fileId: 'F1' },
        options: {},
        overrideAccess: false,
        instanceSlug: 'slack',
        req: { frogbot: { config: {} } } as unknown as FrogBotRequest,
      }),
    ).rejects.toThrow('Slack requires a files collection.');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers challenges and accepts valid Slack retries within the timestamp window', async () => {
    const body = `\n${JSON.stringify({ challenge: 'challenge' }, null, 2)}\n`;
    const http = signedHttpRequest(body);
    const req = pieceRequest(http);
    req.data = { challenge: 'challenge' };

    await expect(
      verifySlackWebhook({ req: pieceRequest(http.clone()), options: { signingSecret } }),
    ).resolves.toBe(true);
    await expect(
      verifySlackWebhook({ req: pieceRequest(http.clone()), options: { signingSecret } }),
    ).resolves.toBe(true);

    const response = await pieceInstanceRuntime(
      createSlack({ signingSecret }),
    ).definition.webhook?.handshake?.({ req: coreRequest(http), options: { signingSecret } });

    await expect(response?.text()).resolves.toBe('challenge');
  });

  it('rejects stale and altered signatures', async () => {
    const body = JSON.stringify({ event: { type: 'message' } });

    await expect(
      verifySlackWebhook({
        req: signedRequest(body, Math.floor(now / 1000) - 301),
        options: { signingSecret },
      }),
    ).resolves.toBe(false);

    const req = signedRequest(body);
    req.headers.set('x-slack-signature', `v0=${'0'.repeat(64)}`);

    await expect(verifySlackWebhook({ req, options: { signingSecret } })).resolves.toBe(false);
  });

  it('parses and filters Events API deliveries', async () => {
    const req = signedRequest('{}');

    req.data = {
      team_id: 'T1',
      event: { type: 'message', channel_type: 'channel', channel: 'C1', text: 'hello' },
    };

    expect(parseSlackWebhook(req)).toEqual({ event: 'message' });

    const emitted = await channelMessageCreated.run({
      client: createSlackClient({ auth: { botToken: 'xoxb-test', teamId: 'T1' } }),
      input: { channel: 'C1', ignoreBots: false },
      options: {},
      req,
    });

    expect(emitted[0]?.data).toMatchObject({ channel: 'C1' });
  });

  const inChannel = { channel_type: 'channel', channel: 'C1', text: '<@UBOT> help' };
  const inDirect = { channel_type: 'im', channel: 'D1', text: '<@UBOT> help' };
  const channelDrops = [{ channel_type: 'im' }, { channel: 'C2' }];
  const directDrops = [{ channel_type: 'channel' }, { user: 'USELF' }];

  it.each([
    { trigger: messageCreated, input: {}, message: inChannel, drops: [{ channel_type: 'im' }] },
    {
      trigger: channelMessageCreated,
      input: { channel: 'C1' },
      message: inChannel,
      drops: channelDrops,
    },
    {
      trigger: channelMentionCreated,
      input: { users: ['UBOT'], channels: ['C1'] },
      message: inChannel,
      drops: [...channelDrops, { text: 'help' }],
    },
    {
      trigger: channelCommandCreated,
      input: { user: 'UBOT', channels: ['C1'] },
      message: inChannel,
      drops: [...channelDrops, { text: '<@UBOT> unknown' }],
    },
    {
      trigger: directMessageCreated,
      input: { ignoreSelfMessages: true },
      message: inDirect,
      drops: directDrops,
    },
    {
      trigger: directMentionCreated,
      input: { user: 'UBOT', ignoreSelfMessages: true },
      message: inDirect,
      drops: [...directDrops, { text: 'help' }],
    },
    {
      trigger: directCommandCreated,
      input: { user: 'UBOT', ignoreSelfMessages: true },
      message: inDirect,
      drops: [...directDrops, { text: '<@UBOT> unknown' }],
    },
  ])('filters message deliveries for $trigger.slug', async ({ trigger, input, message, drops }) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(Response.json({ ok: true, user_id: 'USELF' }))),
    );

    const run = (change = {}) =>
      trigger.run({
        client: createSlackClient({ auth: { botToken: 'xoxb-test', teamId: 'T1' } }),
        input: trigger.input.parse({ ignoreBots: true, ...input }) as never,
        options: {},
        req: messageRequest({ ...message, ...change }),
      });

    const [emitted] = await run();

    expect(emitted?.data).toMatchObject(message);

    for (const drop of [{ bot_id: 'B1' }, ...drops]) {
      await expect(run(drop)).resolves.toEqual([]);
    }
  });

  it('rejects a trigger delivery from another Slack workspace', async () => {
    const req = signedRequest('{}');

    req.data = {
      team_id: 'T2',
      event: { type: 'message', channel_type: 'channel', channel: 'C1', text: 'hello' },
    };

    await expect(
      channelMessageCreated.run({
        client: createSlackClient({ auth: { botToken: 'xoxb-test', teamId: 'T1' } }),
        input: { channel: 'C1', ignoreBots: false },
        options: {},
        req,
      }),
    ).resolves.toEqual([]);
  });

  it('parses modal interactions and strips their token', async () => {
    const req = signedRequest('payload=encoded');

    req.data = {
      payload: JSON.stringify({
        type: 'view_submission',
        token: 'secret',
        team: { id: 'T1' },
        view: { id: 'V1' },
      }),
    };

    expect(parseSlackWebhook(req)).toEqual({ event: 'modal_interaction' });

    const emitted = await modalInteraction.run({
      client: createSlackClient({ auth: { botToken: 'xoxb-test', teamId: 'T1' } }),
      input: { interactionType: 'view_submission' },
      options: {},
      req,
    });

    expect(emitted[0]?.data).toEqual({
      type: 'view_submission',
      team: { id: 'T1' },
      view: { id: 'V1' },
    });
  });
});
