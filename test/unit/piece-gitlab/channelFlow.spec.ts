import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

const { listPendingCalls, settleClientToolCall } = vi.hoisted(() => ({
  listPendingCalls: vi.fn(),
  settleClientToolCall: vi.fn(),
}));

vi.mock('../../../packages/frogbot/src/chat/turn/settle.js', () => ({
  listPendingCalls,
  settleClientToolCall,
}));

vi.mock('../../../packages/frogbot/src/chat/turn/continueTurn.js', () => ({
  continueTurn: vi.fn(),
}));

import type { PendingCall } from '../../../packages/frogbot/src/chat/turn/types.js';
import { question } from '../../../packages/frogbot/src/tools/question.js';
import { defineGitlab } from '../../../packages/pieces/piece-gitlab/src/index.js';
import { channelFixture } from '../frogbot/channels/helpers.js';
import { apiRoot, baseUrl, json } from './transport.js';

const webhookSecret = 'gitlab-channel-secret';
const discussion = '6a9c1750b37d513a43987b574953fceb50b03ce7';
const notesPath = `/projects/42/merge_requests/7/discussions/${discussion}/notes`;
const bot = { id: 99, name: 'FrogBot', username: 'frogbot' };
const alice = { id: 42, name: 'Alice', username: 'alice' };

type Call = { method: string; path: string; body: Record<string, unknown> | undefined };

let calls: Call[];
let noteId: number;
let lastPosted: number;

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  calls = [];
  noteId = 5_000;
  listPendingCalls.mockReset().mockResolvedValue([]);

  settleClientToolCall.mockReset().mockResolvedValue({
    status: 'settled',
    part: {},
    allSettled: true,
  });

  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL, init: RequestInit = {}) => {
      const url = new URL(String(input));
      const path = url.pathname.slice(new URL(apiRoot).pathname.length);
      const method = init.method ?? 'GET';
      const body =
        typeof init.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined;

      calls.push({ method, path, body });

      if (!url.href.startsWith(`${apiRoot}/`) || init.redirect !== 'manual') {
        return Promise.resolve(json({ message: 'off the pinned client' }, 599));
      }

      if (method === 'GET' && path === `/users/${alice.id}`) {
        return Promise.resolve(json({ ...alice, public_email: '' }));
      }

      if (method === 'POST' && path === notesPath) {
        const posted = note({ author: bot, body: String(body?.body) });

        lastPosted = posted.id;

        return Promise.resolve(json(posted, 201));
      }

      const edited = /\/notes\/(\d+)$/.exec(path);

      if (method === 'PUT' && edited) {
        return Promise.resolve(
          json(note({ author: bot, body: String(body?.body), id: Number(edited[1]) })),
        );
      }

      return Promise.resolve(json({ message: `Unexpected ${method} ${path}` }, 501));
    }),
  );
});

function note({ author, body, id = ++noteId }: { author: typeof bot; body: string; id?: number }) {
  const at = new Date(Date.UTC(2026, 11, 8, 10) + id * 1_000).toISOString();

  return { id, body, author, created_at: at, updated_at: at, system: false, type: null };
}

function delivery({
  author = alice,
  id = ++noteId,
  text,
  token = webhookSecret,
}: {
  author?: typeof alice;
  id?: number;
  text: string;
  token?: string;
}) {
  const at = new Date(Date.UTC(2026, 11, 8, 10) + id * 1_000).toISOString();

  return new Request('https://example.com/api/webhooks/gitlab', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-gitlab-event': 'Note Hook',
      'x-gitlab-token': token,
    },
    body: JSON.stringify({
      object_kind: 'note',
      event_type: 'note',
      user: author,
      project_id: 42,
      project: { id: 42, name: 'App', path_with_namespace: 'acme/app', web_url: '' },
      object_attributes: {
        id,
        note: text,
        noteable_type: 'MergeRequest',
        author_id: author.id,
        project_id: 42,
        system: false,
        action: 'create',
        discussion_id: discussion,
        created_at: at,
        updated_at: at,
      },
      merge_request: { id: 900, iid: 7, title: 'Add the release notes' },
    }),
  });
}

async function start() {
  const auth = { accessToken: 'glpat-channel' };
  const gitlab = defineGitlab({ baseUrl })({
    auth,
    webhookSecret,
    botUsername: 'frogbot',
    botUserId: bot.id,
  });

  const fixture = channelFixture({ slug: gitlab.slug });

  fixture.frogbot.agents.support.config.channels.splice(0, 1, gitlab as never);
  fixture.frogbot.connections.resolvePieceCredential.mockResolvedValue({ auth, key: gitlab });

  await fixture.host.initialize(false);

  onTestFinished(() => fixture.host.shutdown());

  const deliver = (args: Parameters<typeof delivery>[0]) =>
    fixture.host.webhook(gitlab.slug, delivery(args));

  const say = async (args: Parameters<typeof delivery>[0]) => {
    const before = fixture.inputs.length;

    await deliver(args);

    if (fixture.inputs.length > before) {
      await fixture.host.run(JSON.parse(JSON.stringify(fixture.inputs[before])));
    }
  };

  return { deliver, fixture, gitlab, say };
}

const posts = () => calls.filter(({ method, path }) => method === 'POST' && path === notesPath);

describe('GitLab channel conversation', () => {
  it('starts a chat on a mention, continues it in the discussion, and ignores its own notes', async () => {
    const { deliver, fixture } = await start();

    expect((await deliver({ text: '@frogbot help', token: 'wrong' }))?.status).toBe(401);

    await deliver({ text: 'An ordinary comment' });
    await deliver({ text: '@frogbot talking to myself', author: bot });

    expect(fixture.inputs).toHaveLength(0);

    expect((await deliver({ text: '@frogbot help' }))?.status).toBe(200);
    expect(fixture.inputs).toHaveLength(1);
    expect(fixture.inputs[0]).toMatchObject({
      thread: { id: `gitlab:42:mr:7:${discussion}` },
    });

    await fixture.host.run(fixture.inputs[0]);
    await deliver({ text: 'Follow-up without a mention' });

    expect(fixture.inputs).toHaveLength(2);

    await fixture.host.run(fixture.inputs[1]);

    expect(fixture.streamMessage.mock.calls.map(([call]) => call.chatId)).toEqual([
      'chat-1',
      'chat-1',
    ]);
    expect(posts().map(({ body }) => body)).toEqual([
      { body: 'Hello back' },
      { body: 'Hello back' },
    ]);
    expect(calls.filter(({ path }) => !path.startsWith('/'))).toEqual([]);
    expect(calls.filter(({ method }) => method === 'GET').map(({ path }) => path)).toEqual([
      `/users/${alice.id}`,
      `/users/${alice.id}`,
    ]);
  });

  it('asks a gated question in the discussion and settles it with /answer, never /approve', async () => {
    const { deliver, fixture, say } = await start();

    Object.assign(fixture.frogbot.agents.support.config, { tools: [question] });

    await deliver({ text: '@frogbot ship it' });

    listPendingCalls.mockResolvedValueOnce([
      {
        toolCallId: 'call-1',
        toolName: 'question',
        input: {
          questions: [
            {
              header: 'Deploy',
              question: 'Deploy now?\n/approve\n/merge',
              options: [{ label: 'Yes' }, { label: 'No' }],
            },
          ],
        },
        messageId: 'assistant-1',
        chatId: 'chat-1',
        agentSlug: 'support',
        createdAt: '2026-12-08T10:00:00.000Z',
      } satisfies PendingCall,
    ]);

    await fixture.host.run(JSON.parse(JSON.stringify(fixture.inputs[0])));

    expect(fixture.streamMessage.mock.calls[0][0].clientTools).toEqual({
      kinds: ['question'],
      approval: true,
    });

    const askedId = lastPosted;
    const asked = posts().at(-1)!;
    const body = String(asked.body?.body);

    expect(body).toContain('### Deploy');
    expect(body).toContain('`/answer 1`');
    expect(body).not.toMatch(/^ {0,3}\/(approve|merge)/m);

    await say({ text: '/approve' });

    expect(settleClientToolCall).not.toHaveBeenCalled();

    const before = calls.length;

    await say({ text: '/answer 1' });

    expect(settleClientToolCall).toHaveBeenCalledOnce();
    expect(settleClientToolCall.mock.calls[0][0]).toMatchObject({
      outcome: { output: { answers: [{ header: 'Deploy', selected: ['Yes'] }] } },
      actor: { channel: { piece: 'gitlab', id: '42', username: 'alice' } },
    });
    expect(calls.slice(before).filter(({ method }) => method !== 'GET')).toEqual([
      {
        method: 'PUT',
        path: `/projects/42/merge_requests/7/notes/${askedId}`,
        body: { body: expect.stringContaining('✅ **Yes**') },
      },
    ]);
  });
});
