import { createHmac } from 'node:crypto';

import MarkdownIt from 'markdown-it';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { findUserByEmail } = vi.hoisted(() => ({ findUserByEmail: vi.fn() }));

vi.mock('frogbot/pieces', async () => ({
  ...(await import('../../../packages/frogbot/src/exports/pieces.js')),
  findUserByEmail,
}));

import {
  escapeQuickActions,
  gitlabChannel,
} from '../../../packages/pieces/piece-gitlab/src/channel.js';
import { createGitlabClient } from '../../../packages/pieces/piece-gitlab/src/client.js';
import { gitlabRoot } from '../../../packages/pieces/piece-gitlab/src/config.js';
import { apiRoot, baseUrl, installGitlab, json } from './transport.js';

const root = gitlabRoot(baseUrl);
const channel = gitlabChannel({ root, slug: 'gitlab' });
const auth = { accessToken: 'glpat-option' };
const signingToken = `whsec_${Buffer.alloc(32, 7).toString('base64')}`;
const silent = { debug() {}, info() {}, warn() {}, error() {}, child: () => silent };
const threadId = 'gitlab:42:mr:7:6a9c1750b37d513a43987b574953fceb50b03ce7';

type Adapter = ReturnType<typeof channel.adapter>;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  findUserByEmail.mockReset();
});

function adapter(options: Parameters<typeof channel.adapter>[0]['options']) {
  const built = channel.adapter({ auth, options });

  Object.assign(built, { logger: silent });

  return built;
}

async function initialize(built: Adapter) {
  const chat = { processMessage: vi.fn(), processReaction: vi.fn() };

  await built.initialize(chat as never);

  return chat;
}

function noteHook(headers: Record<string, string>, body = noteBody()) {
  return new Request('https://example.com/api/webhooks/gitlab', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-gitlab-event': 'Note Hook', ...headers },
    body,
  });
}

function noteBody() {
  return JSON.stringify({
    object_kind: 'note',
    user: { id: 42, name: 'Alice', username: 'alice' },
    project_id: 42,
    project: { id: 42, name: 'App', path_with_namespace: 'acme/app', web_url: '' },
    object_attributes: {
      id: 700,
      note: '@frogbot help',
      noteable_type: 'MergeRequest',
      author_id: 42,
      project_id: 42,
      system: false,
      action: 'create',
      discussion_id: '6a9c1750b37d513a43987b574953fceb50b03ce7',
      created_at: '2026-12-08T10:00:00Z',
      updated_at: '2026-12-08T10:00:00Z',
    },
    merge_request: { id: 900, iid: 7 },
  });
}

function signed(body: string, token = signingToken) {
  const id = 'msg_1';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(token.replace(/^whsec_/, ''), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');

  return {
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': `v1,${signature}`,
  };
}

describe('GitLab channel adapter', () => {
  it('reads no GITLAB_* environment variable, even when every one conflicts', async () => {
    vi.stubEnv('GITLAB_TOKEN', 'glpat-env');
    vi.stubEnv('GITLAB_API_URL', 'https://evil.example/api/v4');
    vi.stubEnv('GITLAB_WEBHOOK_SECRET', 'env-secret');
    vi.stubEnv('GITLAB_WEBHOOK_SIGNING_TOKEN', `whsec_${Buffer.alloc(32, 9).toString('base64')}`);
    vi.stubEnv('GITLAB_BOT_USERNAME', 'env-bot');
    vi.stubEnv('GITLAB_BOT_USER_ID', '666');

    const { requests } = installGitlab(({ method, url }) =>
      method === 'POST' && url.pathname.endsWith('/notes')
        ? json({ id: 1, body: 'hi', author: { id: 99, username: 'frogbot', name: 'FrogBot' } }, 201)
        : undefined,
    );

    const built = adapter({
      webhookSecret: 'option-secret',
      botUsername: 'frogbot',
      botUserId: 99,
    });

    const chat = await initialize(built);

    expect(built.userName).toBe('frogbot');
    expect(built.botUserId).toBe('99');

    await built.postMessage(threadId, { raw: 'hi' });

    expect(requests.map(({ url, headers }) => [url.origin, headers.get('authorization')])).toEqual([
      [new URL(apiRoot).origin, 'Bearer glpat-option'],
    ]);
    expect(requests[0].url.pathname.startsWith('/gitlab/api/v4/')).toBe(true);

    expect((await built.handleWebhook(noteHook({ 'x-gitlab-token': 'env-secret' }))).status).toBe(
      401,
    );
    expect(
      (
        await built.handleWebhook(
          noteHook(signed(noteBody(), process.env.GITLAB_WEBHOOK_SIGNING_TOKEN)),
        )
      ).status,
    ).toBe(401);
    expect(
      (await built.handleWebhook(noteHook({ 'x-gitlab-token': 'option-secret' }))).status,
    ).toBe(200);
    expect(chat.processMessage).toHaveBeenCalledOnce();
  });

  it('learns its username and id from the token, not the environment, when they are not set', async () => {
    vi.stubEnv('GITLAB_BOT_USERNAME', 'env-bot');
    vi.stubEnv('GITLAB_BOT_USER_ID', '666');

    const { requests } = installGitlab();
    const built = adapter({ webhookSecret: 'option-secret' });

    await initialize(built);

    expect(requests.map(({ url }) => url.pathname)).toEqual(['/gitlab/api/v4/user']);
    expect(built.userName).toBe('raymond_smith');
    expect(built.botUserId).toBe('1');
  });

  it('accepts a signing-token-only setup and refuses a bad signature', async () => {
    installGitlab();

    const built = adapter({
      webhookSigningToken: signingToken,
      botUsername: 'frogbot',
      botUserId: 99,
    });

    const chat = await initialize(built);
    const body = noteBody();

    expect((await built.handleWebhook(noteHook(signed(body)))).status).toBe(200);
    expect(
      (
        await built.handleWebhook(
          noteHook(signed(body, `whsec_${Buffer.alloc(32, 1).toString('base64')}`)),
        )
      ).status,
    ).toBe(401);
    expect((await built.handleWebhook(noteHook({}))).status).toBe(401);
    expect(chat.processMessage).toHaveBeenCalledOnce();
  });

  it('refuses to start without a webhook secret or signing token', () => {
    expect(() => channel.adapter({ auth, options: {} })).toThrow(
      'GitLab channels require a webhookSecret or webhookSigningToken option.',
    );
  });

  it('does not follow a redirect to another host', async () => {
    const { requests } = installGitlab(({ url }) =>
      url.hostname === 'gitlab.example.com'
        ? new Response(null, {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest' },
          })
        : undefined,
    );

    const built = adapter({
      webhookSecret: 'option-secret',
      botUsername: 'frogbot',
      botUserId: 99,
    });

    await expect(built.postMessage(threadId, { raw: 'hi' })).rejects.toThrow(
      'GitLab API redirects are not allowed.',
    );
    expect(requests).toHaveLength(1);
    expect(requests[0].redirect).toBe('manual');
  });

  it('turns a GitLab error into the adapter error for its status', async () => {
    installGitlab(() => json({ message: '403 Forbidden' }, 403));

    const built = adapter({
      webhookSecret: 'option-secret',
      botUsername: 'frogbot',
      botUserId: 99,
    });

    await expect(built.postMessage(threadId, { raw: 'hi' })).rejects.toMatchObject({
      name: 'PermissionError',
    });
  });

  it('escapes quick actions in everything it posts or edits', async () => {
    const { requests } = installGitlab(({ method }) =>
      method === 'POST' || method === 'PUT'
        ? json({ id: 1, body: '', author: { id: 99, username: 'frogbot', name: 'FrogBot' } }, 201)
        : undefined,
    );

    const built = adapter({
      webhookSecret: 'option-secret',
      botUsername: 'frogbot',
      botUserId: 99,
    });

    await built.postMessage(threadId, { markdown: 'Done.\n/merge\n  /approve' });
    await built.editMessage(threadId, '1', { raw: '/close' });

    expect(requests.map(({ body }) => (body as { body: string }).body)).toEqual([
      'Done.\n\\/merge\n  \\/approve',
      '\\/close',
    ]);
  });
});

describe('escapeQuickActions', () => {
  it('escapes a slash command at the start of a line, up to three spaces in', () => {
    expect(escapeQuickActions('/approve\n   /merge\nsee /close\n    /code')).toBe(
      '\\/approve\n   \\/merge\nsee /close\n    /code',
    );
  });

  it('leaves fenced code alone and resumes after the fence closes', () => {
    expect(escapeQuickActions('```sh\n/merge\n~~~\n/still code\n```\n/approve')).toBe(
      '```sh\n/merge\n~~~\n/still code\n```\n\\/approve',
    );
  });
});

describe('GitLab channel identity', () => {
  const req = { frogbot: {} } as never;
  const client = createGitlabClient({ auth, root });
  const author = { userId: '42', userName: 'alice', fullName: 'Alice', isBot: false, isMe: false };

  it('links the author by their GitLab email', async () => {
    installGitlab(({ url }) =>
      url.pathname.endsWith('/users/42')
        ? json({ id: 42, username: 'alice', public_email: ' Alice@Example.com ' })
        : undefined,
    );

    findUserByEmail.mockResolvedValue({ id: 7, collection: 'users' });

    await expect(channel.identity({ author, client, req })).resolves.toEqual({
      id: 7,
      collection: 'users',
    });
    expect(findUserByEmail).toHaveBeenCalledWith(req, 'alice@example.com');
  });

  it('leaves an author without an email unlinked', async () => {
    installGitlab(({ url }) =>
      url.pathname.endsWith('/users/42')
        ? json({ id: 42, username: 'alice', public_email: '' })
        : undefined,
    );

    await expect(channel.identity({ author, client, req })).resolves.toBeNull();
    expect(findUserByEmail).not.toHaveBeenCalled();
  });

  it('never looks up a non-numeric author id', async () => {
    const { requests } = installGitlab();

    await expect(
      channel.identity({ author: { ...author, userId: '../admin' }, client, req }),
    ).resolves.toBeNull();
    expect(requests).toHaveLength(0);
  });
});

describe('GitLab channel quick actions against CommonMark', () => {
  const bodies = [
    '```a`b\n/approve\n```',
    '~~~a~b\n/approve\n~~~',
    '```\ncode\n````x\n/approve\n',
    '1. Steps:\n   ```sh\n   make\n/approve\n```',
    '<pre>\n\n/approve\n</pre>',
    '\t/approve',
  ];

  it.each(
    bodies.flatMap(
      (text) =>
        [
          ['markdown', text],
          ['raw', text],
        ] as const,
    ),
  )('never posts a paragraph line GitLab would run, from %s %j', async (kind, text) => {
    const { requests } = installGitlab(({ method }) =>
      method === 'POST'
        ? json({ id: 1, body: '', author: { id: 99, username: 'frogbot', name: 'F' } }, 201)
        : undefined,
    );

    const built = adapter({ webhookSecret: 's', botUsername: 'frogbot', botUserId: 99 });

    await built.postMessage(threadId, { [kind]: text } as never);

    const posted = (requests[0].body as { body: string }).body;

    expect(posted).not.toMatch(/^\s*\/approve/m);

    const paragraphs = new MarkdownIt({ html: true })
      .parse(posted, {})
      .filter(({ type }) => type === 'inline')
      .map(({ content }) => content);

    expect(paragraphs.some((line) => /^\s*\/approve/m.test(line))).toBe(false);
  });
});

describe('GitLab channel mentions with an unknown username', () => {
  it('treats nothing as a mention while the bot username is unknown', async () => {
    installGitlab(() => json({ message: 'down' }, 500));

    const built = adapter({ webhookSecret: 's', botUserId: 99 });
    const chat = await initialize(built);
    const body = JSON.parse(noteBody()) as { object_attributes: { note: string } };

    body.object_attributes.note = 'meet @ 5pm';

    await built.handleWebhook(noteHook({ 'x-gitlab-token': 's' }, JSON.stringify(body)));

    expect(chat.processMessage.mock.calls[0]?.[2]).toMatchObject({ isMention: false });
  });
});
