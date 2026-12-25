import { createHmac, randomBytes } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

import type { FrogBotRequest } from 'frogbot';

import { pieceFactoryDefinition } from '../../../packages/frogbot/src/pieces/definePiece.js';
import { createGitlabClient } from '../../../packages/pieces/piece-gitlab/src/client.js';
import { gitlabRoot } from '../../../packages/pieces/piece-gitlab/src/config.js';
import { createGitlab } from '../../../packages/pieces/piece-gitlab/src/index.js';
import {
  commentCreated,
  mergeRequestActivity,
  pipelineFinished,
} from '../../../packages/pieces/piece-gitlab/src/triggers.js';
import { baseUrl, fixture, installGitlab, json } from './transport.js';

const auth = { accessToken: 'glpat-test' };
const key = randomBytes(32);
const signingToken = `whsec_${key.toString('base64')}`;
const secret = 'gitlab-secret-token';
const verify = pieceFactoryDefinition(createGitlab).webhook!.verify!;
const body = JSON.stringify(fixture('note-hook'));

function sign(id: string, timestamp: number, value = body, signingKey = key) {
  return `v1,${createHmac('sha256', signingKey).update(`${id}.${timestamp}.${value}`).digest('base64')}`;
}

function delivery(headers: Record<string, string>, extra: Partial<FrogBotRequest> = {}) {
  const request = new Request('https://app.test/api/webhooks/gitlab', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-gitlab-event': 'Note Hook', ...headers },
    body,
  });

  return Object.assign(request, {
    data: JSON.parse(body) as Record<string, unknown>,
    ...extra,
  }) as unknown as FrogBotRequest;
}

function signed(timestamp = Math.floor(Date.now() / 1000)) {
  return {
    'webhook-id': 'msg_2KWPBgLlAfxdpx2AI54pPJ85f4W',
    'webhook-timestamp': String(timestamp),
    'webhook-signature': sign('msg_2KWPBgLlAfxdpx2AI54pPJ85f4W', timestamp),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GitLab webhook verification', () => {
  it('accepts a signing-token-only setup', async () => {
    await expect(
      verify({ req: delivery(signed()), options: { webhookSigningToken: signingToken } }),
    ).resolves.toBe(true);
  });

  it('accepts a secret-token-only setup', async () => {
    await expect(
      verify({ req: delivery({ 'x-gitlab-token': secret }), options: { webhookSecret: secret } }),
    ).resolves.toBe(true);
  });

  it('passes when either check matches', async () => {
    const options = { webhookSecret: secret, webhookSigningToken: signingToken };
    const wrongSignature = { ...signed(), 'webhook-signature': sign('other', 1) };

    await expect(
      verify({ req: delivery({ ...wrongSignature, 'x-gitlab-token': secret }), options }),
    ).resolves.toBe(true);
    await expect(
      verify({ req: delivery({ ...signed(), 'x-gitlab-token': 'wrong' }), options }),
    ).resolves.toBe(true);
    await expect(
      verify({ req: delivery({ ...wrongSignature, 'x-gitlab-token': 'wrong' }), options }),
    ).resolves.toBe(false);
  });

  it.each([
    ['a stale timestamp', { ...signed(Math.floor(Date.now() / 1000) - 600) }],
    [
      'another body',
      {
        ...signed(),
        'webhook-signature': sign(
          'msg_2KWPBgLlAfxdpx2AI54pPJ85f4W',
          Math.floor(Date.now() / 1000),
          '{}',
        ),
      },
    ],
    [
      'another key',
      {
        ...signed(),
        'webhook-signature': sign(
          'msg_2KWPBgLlAfxdpx2AI54pPJ85f4W',
          Math.floor(Date.now() / 1000),
          body,
          randomBytes(32),
        ),
      },
    ],
    [
      'text after the signature',
      {
        ...signed(),
        'webhook-signature': `${sign('msg_2KWPBgLlAfxdpx2AI54pPJ85f4W', Math.floor(Date.now() / 1000))},junk`,
      },
    ],
    ['no webhook-id', { ...signed(), 'webhook-id': '' }],
    ['a wrong secret token', { 'x-gitlab-token': 'gitlab-secret-tokem' }],
    ['no credentials', {}],
  ])('refuses %s', async (_name, headers) => {
    await expect(
      verify({
        req: delivery(headers),
        options: { webhookSecret: secret, webhookSigningToken: signingToken },
      }),
    ).resolves.toBe(false);
  });

  it('refuses everything when nothing is configured', async () => {
    await expect(
      verify({ req: delivery({ ...signed(), 'x-gitlab-token': secret }), options: {} }),
    ).resolves.toBe(false);
  });

  it('leaves trigger subscriptions to their own hook token', async () => {
    await expect(
      verify({
        req: delivery({}, { routeParams: { subscription: 'sub-1' } }),
        options: {},
      }),
    ).resolves.toBe(true);
  });

  it('refuses a signing token that is not a GitLab whsec_ token', () => {
    expect(() => createGitlab({ auth, webhookSigningToken: 'not-a-token' })).toThrow();
    expect(() => createGitlab({ auth, webhookSigningToken: signingToken })).not.toThrow();
  });
});

describe('GitLab triggers', () => {
  const client = createGitlabClient({ auth, root: gitlabRoot(baseUrl) });
  const state = { hookId: 1, project: 'diaspora/diaspora-client', secret };

  function run(
    trigger: typeof commentCreated | typeof pipelineFinished | typeof mergeRequestActivity,
    input: Record<string, unknown>,
    payload: Record<string, unknown>,
    headers: Record<string, string> = { 'x-gitlab-token': secret, 'webhook-id': 'msg_1' },
  ) {
    const raw = JSON.stringify(payload);
    const req = {
      headers: new Headers(headers),
      data: payload,
      arrayBuffer: () => new Response(raw).arrayBuffer(),
    } as unknown as FrogBotRequest;

    return trigger.run({
      client,
      input: trigger.input.parse({ project: state.project, ...input }),
      state,
      options: {},
      req,
    });
  }

  it('creates a project hook for only its events and deletes it', async () => {
    const { requests } = installGitlab();
    const input = pipelineFinished.input.parse({ project: 'diaspora/diaspora-client' });
    const created = await pipelineFinished.onEnable({
      client,
      input,
      webhookUrl: 'https://app.test/api/webhooks/gitlab/sub-1',
      options: {},
      req: {} as FrogBotRequest,
    });

    expect(requests[0].url.pathname).toBe(
      '/gitlab/api/v4/projects/diaspora%2Fdiaspora-client/hooks',
    );
    expect(requests[0].body).toEqual({
      url: 'https://app.test/api/webhooks/gitlab/sub-1',
      token: created.secret,
      push_events: false,
      merge_requests_events: false,
      note_events: false,
      pipeline_events: true,
      enable_ssl_verification: true,
    });
    expect(created).toEqual({
      hookId: 1,
      project: 'diaspora/diaspora-client',
      secret: expect.stringMatching(/^[\da-f]{64}$/),
    });

    await pipelineFinished.onDisable({
      client,
      input,
      state: created,
      options: {},
      req: {} as FrogBotRequest,
    });

    expect(`${requests[1].method} ${requests[1].url.pathname}`).toBe(
      'DELETE /gitlab/api/v4/projects/diaspora%2Fdiaspora-client/hooks/1',
    );
  });

  it('treats a hook that is already gone as deleted, and reports other failures', async () => {
    const input = commentCreated.input.parse({ project: 3 });

    installGitlab(() => json({ message: '404 Not found' }, 404));

    await expect(
      commentCreated.onDisable({
        client,
        input,
        state: { ...state, project: 3 },
        options: {},
        req: {} as FrogBotRequest,
      }),
    ).resolves.toBeUndefined();

    installGitlab(() => json({ message: '403 Forbidden' }, 403));

    await expect(
      commentCreated.onDisable({
        client,
        input,
        state: { ...state, project: 3 },
        options: {},
        req: {} as FrogBotRequest,
      }),
    ).rejects.toThrow('(403)');
  });

  it("refuses a delivery without the hook's token", async () => {
    await expect(
      run(commentCreated, {}, fixture('note-hook'), { 'x-gitlab-token': 'wrong' }),
    ).rejects.toThrow('GitLab webhook token is invalid.');
  });

  it('emits a new comment once per webhook-id, then idempotency-key', async () => {
    const note = fixture('note-hook');

    await expect(run(commentCreated, {}, note)).resolves.toEqual([
      { data: note, dedupeKey: 'msg_1' },
    ]);
    await expect(
      run(commentCreated, {}, note, {
        'x-gitlab-token': secret,
        'idempotency-key': 'idem-1',
        'x-gitlab-event-uuid': 'same-for-recursive-hooks',
      }),
    ).resolves.toEqual([{ data: note, dedupeKey: 'idem-1' }]);
  });

  it('answers unwanted events with no events, so GitLab gets a 2xx', async () => {
    const note = fixture<{ object_attributes: Record<string, unknown> }>('note-hook');

    await expect(run(commentCreated, {}, fixture('pipeline-hook'))).resolves.toEqual([]);
    await expect(
      run(
        commentCreated,
        {},
        { ...note, object_attributes: { ...note.object_attributes, noteable_type: 'Commit' } },
      ),
    ).resolves.toEqual([]);
    await expect(
      run(
        commentCreated,
        {},
        { ...note, object_attributes: { ...note.object_attributes, action: 'update' } },
      ),
    ).resolves.toEqual([]);
    await expect(run(commentCreated, {}, { nonsense: true })).resolves.toEqual([]);
  });

  it('emits finished pipelines, filtered by ref', async () => {
    const pipeline = fixture<{ object_attributes: Record<string, unknown> }>('pipeline-hook');
    const running = {
      ...pipeline,
      object_attributes: { ...pipeline.object_attributes, status: 'running' },
    };

    await expect(run(pipelineFinished, {}, pipeline)).resolves.toHaveLength(1);
    await expect(run(pipelineFinished, { ref: 'main' }, pipeline)).resolves.toHaveLength(1);
    await expect(run(pipelineFinished, { ref: 'release' }, pipeline)).resolves.toEqual([]);
    await expect(run(pipelineFinished, {}, running)).resolves.toEqual([]);
  });

  it('emits merge request activity, filtered by action', async () => {
    const opened = fixture('merge-request-hook');

    await expect(run(mergeRequestActivity, {}, opened)).resolves.toHaveLength(1);
    await expect(
      run(mergeRequestActivity, { actions: ['open', 'merge'] }, opened),
    ).resolves.toHaveLength(1);
    await expect(run(mergeRequestActivity, { actions: ['merge'] }, opened)).resolves.toEqual([]);
  });
});
