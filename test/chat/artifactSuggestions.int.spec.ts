import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { reviewArtifactSuggestion, type ToolCtx, updateChatArtifact } from 'frogbot';
import { documentArtifact } from 'frogbot/agents';
import { resolveChatContext } from 'frogbot/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHAT_ARTIFACTS_SLUG } from '../../packages/frogbot/src/artifacts/collection.js';
import {
  ARTIFACT_MODES_CONTEXT_KEY,
  artifactModePreferenceKey,
} from '../../packages/frogbot/src/artifacts/mode.js';
import type { ArtifactSuggestion } from '../../packages/frogbot/src/artifacts/types.js';
import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed';
import type { StubChatModel } from '../__helpers/shared/StubChatModel';
import { startStubChatModel } from '../__helpers/shared/StubChatModel';
import { generalAgentSlug } from './config.js';
import { agentSlug, chatsSlug, modelPort, usersSlug } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const password = 'frogbot-int-password';

type Written = { id: number | string; revision: number };

type Proposed = Written & { suggestions: string[] };

type Stored = { content: string; revision: number; suggestions: ArtifactSuggestion[] | null };

describe('chat artifact suggestions', () => {
  let booted: BootedFrogBot;
  let model: StubChatModel;
  let restore: (() => void) | undefined;
  let sequence = 0;

  async function signIn(email: string) {
    const user = await booted.frogbot.create({
      collection: usersSlug,
      data: { email, password },
      overrideAccess: true,
    });

    const response = await booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${usersSlug}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      }),
    );

    const { token } = (await response.json()) as { token: string };

    return { user, token };
  }

  async function chatFor(user: { id: number | string }) {
    const req = await booted.frogbot.createRequest({
      user: { ...user, collection: usersSlug },
    } as never);

    const { chatId } = await resolveChatContext({
      req,
      agentSlug,
      incoming: [{ id: `as-${++sequence}`, role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
      tools: {},
    });

    const ctx: ToolCtx = {
      req,
      agent: { slug: generalAgentSlug, runId: `as-run-${sequence}`, chatId },
      overrideAccess: false,
    };

    return { chatId, ctx };
  }

  function tool(slug: string) {
    const found = booted.frogbot.agents.general.config.tools?.find(
      (candidate) => candidate.slug === slug,
    );

    const execute = found && 'execute' in found ? found.execute : undefined;

    if (!execute) throw new Error(`No ${slug} tool.`);

    return (input: unknown, ctx: ToolCtx) => execute(input, ctx) as Promise<unknown>;
  }

  function rest(
    method: string,
    pathname: string,
    token: string | undefined,
    data?: Record<string, unknown>,
  ): Promise<Response> {
    return booted.frogbot.handleRequest(
      new Request(`http://localhost/api/${CHAT_ARTIFACTS_SLUG}${pathname}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `JWT ${token}` } : {}),
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
    );
  }

  async function stored(id: number | string): Promise<Stored> {
    return (await booted.frogbot.findByID({
      collection: CHAT_ARTIFACTS_SLUG,
      id,
      depth: 0,
      overrideAccess: true,
    })) as unknown as Stored;
  }

  function inMode(ctx: ToolCtx, id: number | string, mode: string): void {
    ctx.req.context[ARTIFACT_MODES_CONTEXT_KEY] = { [String(id)]: mode };
  }

  async function documentIn(mode: string, content: string) {
    const { user, token } = await signIn(`person-${++sequence}@frogbot.local`);
    const { ctx } = await chatFor(user);
    const created = (await tool('artifact_create')(
      { kind: 'document', title: 'Plan', content },
      ctx,
    )) as Written;

    inMode(ctx, created.id, mode);

    return { user, token, ctx, created };
  }

  beforeAll(async () => {
    model = await startStubChatModel(modelPort);
    booted = await bootFrogBot(dirname, 'chat-artifacts');
  });

  afterAll(async () => {
    await booted.shutdown();
    await model.close();
  });

  afterEach(() => {
    model.reset();
    restore?.();
    restore = undefined;
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
  });

  it('applies the same review rules to a custom tool that updates a text artifact', async () => {
    const { ctx, created } = await documentIn('suggesting', 'Ship Friday.\n');
    const result = await updateChatArtifact(ctx, documentArtifact, {
      id: created.id,
      baseRevision: 1,
      content: 'Ship Monday.\n',
    });

    expect(result).toMatchObject({ revision: 2, suggestions: [expect.any(String)] });
    expect(await stored(created.id)).toMatchObject({
      content: 'Ship Friday.\n',
      suggestions: [{ anchor: { quote: 'Friday' }, change: 'Monday' }],
    });

    inMode(ctx, created.id, 'editing');

    await expect(
      updateChatArtifact(ctx, documentArtifact, {
        id: created.id,
        baseRevision: 2,
        content: 'Ship Tuesday.\n',
      }),
    ).rejects.toThrow(/open suggestion/);
  });

  it('in Suggesting, artifact_edit proposes one suggestion per match in one write and leaves content alone', async () => {
    const content = 'Ship Friday. Review Friday.\n';
    const { ctx, created } = await documentIn('suggesting', content);

    const one = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'Ship', replace: 'Release' },
      ctx,
    )) as Proposed;

    expect(one).toMatchObject({ revision: 2, suggestions: [expect.any(String)] });

    const all = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'Friday', replace: 'Monday', all: true },
      ctx,
    )) as Proposed;

    expect(all).toMatchObject({
      revision: 3,
      suggestions: [expect.any(String), expect.any(String)],
    });

    const doc = await stored(created.id);

    expect(doc.content).toBe(content);
    expect(doc.suggestions).toHaveLength(3);
    expect(doc.suggestions?.every(({ author }) => author === 'agent')).toBe(true);
  });

  it('in Suggesting, a stale baseRevision returns version_conflict and adds nothing', async () => {
    const { ctx, created, token } = await documentIn('suggesting', 'Ship Friday.\n');

    await rest('PATCH', `/${created.id}`, token, {
      content: 'Ship Friday. Only after legal approval.\n',
      revision: 1,
    });

    const result = await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: 'Ship Monday.\n' },
      ctx,
    );

    expect(result).toMatchObject({ code: 'version_conflict', currentRevision: 2 });
    expect(await stored(created.id)).toMatchObject({ revision: 2, suggestions: [] });
  });

  it('in Suggesting, artifact_write diffs the rewrite into suggestions that accept into the rewrite', async () => {
    const content = '# Plan\n\nEvery plan needs a clear next step.\n\nKeep it short.\n';
    const next = '# Plan\n\nEvery plan needs one next step you can do today.\n\nKeep it brief.\n';
    const { ctx, created, token } = await documentIn('suggesting', content);

    const result = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: next, title: 'Ignored' },
      ctx,
    )) as Proposed;

    expect(result).toMatchObject({ title: 'Plan' });
    expect(result.suggestions).toHaveLength(2);
    expect((await stored(created.id)).content).toBe(content);

    for (const id of result.suggestions) {
      const response = await rest('POST', `/${created.id}/suggestions/${id}/accept`, token);

      expect(response.status).toBe(200);
    }

    expect(await stored(created.id)).toMatchObject({ content: next, revision: 4, suggestions: [] });
  });

  it('Editing and Viewing change content directly', async () => {
    for (const mode of ['editing', 'viewing']) {
      const { ctx, created } = await documentIn(mode, 'Draft.\n');

      await tool('artifact_edit')(
        { id: created.id, baseRevision: 1, find: 'Draft', replace: 'Final' },
        ctx,
      );

      expect(await stored(created.id)).toMatchObject({ content: 'Final.\n', suggestions: [] });
    }
  });

  it('refuses a direct write over text under an open suggestion, and allows one beside it', async () => {
    const { ctx, created } = await documentIn('suggesting', 'Ship Friday.\n\nThanks.\n');

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'Friday', replace: 'Monday' },
      ctx,
    );

    inMode(ctx, created.id, 'editing');

    await expect(
      tool('artifact_edit')(
        { id: created.id, baseRevision: 2, find: 'Friday', replace: 'Sunday' },
        ctx,
      ),
    ).rejects.toThrow(/open suggestion/);

    await expect(
      tool('artifact_write')(
        { id: created.id, baseRevision: 2, content: 'Ship Sunday.\n\nThanks.\n' },
        ctx,
      ),
    ).rejects.toThrow(/open suggestion/);

    expect(await stored(created.id)).toMatchObject({
      content: 'Ship Friday.\n\nThanks.\n',
      revision: 2,
    });

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'Thanks', replace: 'Thank you' },
      ctx,
    );

    const doc = await stored(created.id);

    expect(doc).toMatchObject({ content: 'Ship Friday.\n\nThank you.\n', revision: 3 });
    expect(doc.suggestions).toHaveLength(1);
  });

  it('accepting applies the suggestion; rejecting only drops it; an orphan rejects but cannot accept', async () => {
    const { ctx, created, token } = await documentIn('suggesting', 'Alpha beta gamma.\n');

    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'beta', replace: 'BETA' },
      ctx,
    )) as Proposed;

    const reject = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/reject`, token);

    expect(reject.status).toBe(200);
    expect(await stored(created.id)).toMatchObject({
      content: 'Alpha beta gamma.\n',
      revision: 3,
      suggestions: [],
    });

    const again = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 3, find: 'gamma', replace: 'delta' },
      ctx,
    )) as Proposed;

    await rest('PATCH', `/${created.id}`, token, { content: 'Something else.\n', revision: 4 });

    const accept = await rest(
      'POST',
      `/${created.id}/suggestions/${again.suggestions[0]}/accept`,
      token,
    );

    expect(accept.status).toBe(409);
    expect(await stored(created.id)).toMatchObject({ content: 'Something else.\n', revision: 5 });

    const dropped = await rest(
      'POST',
      `/${created.id}/suggestions/${again.suggestions[0]}/reject`,
      token,
    );

    expect(dropped.status).toBe(200);
    expect(await stored(created.id)).toMatchObject({ revision: 6, suggestions: [] });
  });

  it("refuses the agent's context and anyone outside the chat", async () => {
    const { ctx, created } = await documentIn('suggesting', 'Alpha beta.\n');

    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'beta', replace: 'BETA' },
      ctx,
    )) as Proposed;

    ctx.req.context.frogbotArtifactAgent = ctx.agent.chatId;

    await expect(
      reviewArtifactSuggestion({
        req: ctx.req,
        id: created.id,
        suggestionId: suggestions[0],
        action: 'accept',
      }),
    ).rejects.toMatchObject({ code: 'artifact.person-only' });

    const stranger = await signIn('stranger@frogbot.local');
    const response = await rest(
      'POST',
      `/${created.id}/suggestions/${suggestions[0]}/accept`,
      stranger.token,
    );

    expect(response.ok).toBe(false);
    expect(await stored(created.id)).toMatchObject({ content: 'Alpha beta.\n', revision: 2 });
  });

  it('refuses a review from inside an agent turn, whatever tool makes it', async () => {
    const { user, ctx, created } = await documentIn('suggesting', 'Alpha beta.\n');
    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'beta', replace: 'BETA' },
      ctx,
    )) as Proposed;

    const host = booted.frogbot.agents.general.config.tools?.find(
      (candidate) => candidate.slug === 'artifact_read',
    ) as { execute: (input: unknown, ctx: ToolCtx) => Promise<unknown> };

    const original = host.execute;

    restore = () => {
      host.execute = original;
    };

    let outcome: string | undefined;

    host.execute = async (_input, turn) => {
      outcome = await reviewArtifactSuggestion({
        req: turn.req,
        id: created.id,
        suggestionId: suggestions[0],
        action: 'accept',
      }).then(
        () => 'accepted',
        (error: { code?: string }) => error.code ?? 'refused',
      );

      return {};
    };

    model.respond(
      { toolCalls: [{ id: 'call-review', name: 'artifact_read', input: { id: created.id } }] },
      { text: 'Done.' },
    );

    model.respondTitle({ text: 'Suggestion review' });

    await booted.frogbot.agents.general.generate({
      req: await booted.frogbot.createRequest({
        user: { ...user, collection: usersSlug },
      } as never),
      prompt: 'Accept it.',
    });

    await vi.waitFor(async () => {
      const { docs } = await booted.frogbot.find({
        collection: chatsSlug,
        where: { title: { equals: 'Suggestion review' } },
        overrideAccess: true,
      });

      expect(docs).toHaveLength(1);
    });

    expect(outcome).toBe('artifact.person-only');
    expect((await stored(created.id)).content).toBe('Alpha beta.\n');
  });

  it("sets a person's suggestion author and id on the server, ignoring the body's", async () => {
    const { created, token } = await documentIn('suggesting', 'Alpha beta.\n');

    const response = await rest('PATCH', `/${created.id}`, token, {
      revision: 1,
      suggestions: [
        {
          id: 'chosen-by-client',
          author: 'agent',
          createdAt: '2000-01-01T00:00:00.000Z',
          anchor: { quote: 'beta', before: 'Alpha ', after: '.\n' },
          change: 'BETA',
        },
      ],
    });

    expect(response.status).toBe(200);

    const [suggestion] = (await stored(created.id)).suggestions ?? [];

    expect(suggestion).toMatchObject({ author: 'person', change: 'BETA' });
    expect(suggestion?.id).not.toBe('chosen-by-client');
    expect(suggestion?.createdAt).not.toBe('2000-01-01T00:00:00.000Z');
  });

  it('a suggestion survives an unrelated agent write elsewhere', async () => {
    const content = `Intro.\n\n${'Filler text. '.repeat(8)}\n\nThe target sentence.\n`;
    const { ctx, created, token } = await documentIn('suggesting', content);

    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'target', replace: 'chosen' },
      ctx,
    )) as Proposed;

    inMode(ctx, created.id, 'editing');

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'Intro.', replace: 'A new intro.' },
      ctx,
    );

    await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect((await stored(created.id)).content).toBe(
      content.replace('Intro.', 'A new intro.').replace('target', 'chosen'),
    );
  });

  it('an orphaned suggestion never moves to another occurrence when its own text is deleted', async () => {
    const content = 'Alpha fox one.\n\nBeta fox two.\n';
    const { ctx, created, token } = await documentIn('suggesting', content);

    const { suggestions } = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: 'Alpha cat one.\n\nBeta fox two.\n' },
      ctx,
    )) as Proposed;

    await rest('PATCH', `/${created.id}`, token, { content: 'Beta fox two.\n', revision: 2 });

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(409);
    expect((await stored(created.id)).content).toBe('Beta fox two.\n');
  });

  it('an orphan never moves to another line that starts the same way', async () => {
    const { ctx, created, token } = await documentIn(
      'suggesting',
      'The fox one.\n\nThe fox two.\n',
    );

    const { suggestions } = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: 'The cat one.\n\nThe fox two.\n' },
      ctx,
    )) as Proposed;

    await rest('PATCH', `/${created.id}`, token, { content: 'The fox two.\n', revision: 2 });

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(409);
    expect((await stored(created.id)).content).toBe('The fox two.\n');
  });

  it('keeps a suggestion on the original year when an edit inserts a similar sentence before it', async () => {
    const { ctx, created, token } = await documentIn(
      'suggesting',
      'Our plan is simple. We hire in 2025. We train the team in stages.\n',
    );

    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: '2025', replace: '2026' },
      ctx,
    )) as Proposed;

    inMode(ctx, created.id, 'editing');

    await tool('artifact_edit')(
      {
        id: created.id,
        baseRevision: 2,
        find: 'simple. ',
        replace: 'simple. We hire in 2025 and 2026. ',
      },
      ctx,
    );

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(200);
    expect((await stored(created.id)).content).toBe(
      'Our plan is simple. We hire in 2025 and 2026. We hire in 2026. We train the team in stages.\n',
    );
  });

  it('keeps a suggestion on the original word when an accepted insert starts with that word', async () => {
    const { ctx, created, token } = await documentIn('suggesting', 'Ship.\n');
    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'Ship', replace: 'Launch' },
      ctx,
    )) as Proposed;

    const patch = await rest('PATCH', `/${created.id}`, token, {
      revision: 2,
      suggestions: [
        ...((await stored(created.id)).suggestions ?? []),
        { anchor: { before: '', quote: '', after: 'Ship.\n' }, change: 'Ship v1. ' },
      ],
    });

    expect(patch.status).toBe(200);

    const [, insert] = (await stored(created.id)).suggestions ?? [];
    const acceptInsert = await rest(
      'POST',
      `/${created.id}/suggestions/${insert.id}/accept`,
      token,
    );

    expect(acceptInsert.status).toBe(200);

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(200);
    expect((await stored(created.id)).content).toBe('Ship v1. Launch.\n');
  });

  it('allows rejection only after a save deletes the original line and leaves a similar one', async () => {
    const heading = 'Shopping list for the coming week.\n\n';
    const { ctx, created, token } = await documentIn(
      'suggesting',
      heading + 'The fox one.\n\nThe fox two.\n',
    );

    const { suggestions } = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: heading + 'The cat one.\n\nThe fox two.\n' },
      ctx,
    )) as Proposed;

    const remaining = heading + 'The fox two.\n';
    const save = await rest('PATCH', `/${created.id}`, token, { content: remaining, revision: 2 });

    expect(save.status).toBe(200);

    const review = `/${created.id}/suggestions/${suggestions[0]}`;
    const accept = await rest('POST', `${review}/accept`, token);

    expect(accept.status).toBe(409);

    const reject = await rest('POST', `${review}/reject`, token);

    expect(reject.status).toBe(200);
    expect(await stored(created.id)).toMatchObject({ content: remaining, suggestions: [] });
  });

  it('keeps protecting a suggestion after an edit beside it', async () => {
    const content = 'Alpha fox one.\n\nBeta fox two.\n';
    const { ctx, created, token } = await documentIn('suggesting', content);

    const { suggestions } = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: 'Alpha cat one.\n\nBeta fox two.\n' },
      ctx,
    )) as Proposed;

    inMode(ctx, created.id, 'editing');

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'Alpha', replace: 'Gamma' },
      ctx,
    );

    await expect(
      tool('artifact_edit')(
        { id: created.id, baseRevision: 3, find: 'Gamma fox one.\n\n', replace: '' },
        ctx,
      ),
    ).rejects.toThrow(/open suggestion/);

    await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect((await stored(created.id)).content).toBe('Gamma cat one.\n\nBeta fox two.\n');
  });

  it('allows a direct write that changes words beside a suggestion but not its text', async () => {
    const { ctx, created } = await documentIn('suggesting', 'The quick fox jumps.\n');

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'fox', replace: 'cat' },
      ctx,
    );

    inMode(ctx, created.id, 'editing');

    await tool('artifact_write')(
      { id: created.id, baseRevision: 2, content: 'The slow fox leaps.\n' },
      ctx,
    );

    expect(await stored(created.id)).toMatchObject({
      content: 'The slow fox leaps.\n',
      revision: 3,
    });
  });

  it('a suggestion survives an agent edit to the word next to it', async () => {
    const { ctx, created, token } = await documentIn('suggesting', 'Alpha beta gamma.\n');
    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'gamma', replace: 'delta' },
      ctx,
    )) as Proposed;

    inMode(ctx, created.id, 'editing');

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'beta', replace: 'BETA' },
      ctx,
    );

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(200);
    expect((await stored(created.id)).content).toBe('Alpha BETA delta.\n');
  });

  it('accepting one of two neighbouring suggestions leaves the other acceptable and protected', async () => {
    const { ctx, created, token } = await documentIn('suggesting', 'Alpha beta gamma.\n');
    const first = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'beta', replace: 'BETA' },
      ctx,
    )) as Proposed;

    const second = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'gamma', replace: 'GAMMA' },
      ctx,
    )) as Proposed;

    const one = await rest(
      'POST',
      `/${created.id}/suggestions/${first.suggestions[0]}/accept`,
      token,
    );

    expect(one.status).toBe(200);

    inMode(ctx, created.id, 'editing');

    await expect(
      tool('artifact_edit')(
        { id: created.id, baseRevision: 4, find: 'gamma', replace: 'omega' },
        ctx,
      ),
    ).rejects.toThrow(/open suggestion/);

    const two = await rest(
      'POST',
      `/${created.id}/suggestions/${second.suggestions[0]}/accept`,
      token,
    );

    expect(two.status).toBe(200);
    expect(await stored(created.id)).toMatchObject({
      content: 'Alpha BETA GAMMA.\n',
      suggestions: [],
    });
  });

  it('a direct write that adds a similar sentence never moves an open suggestion onto it', async () => {
    const content = '# Plan\n\nWe ship the beta in 2025.\n\n## Risks\n\nHiring is slow.\n';
    const added =
      '# Plan\n\nWe ship the beta in 2025.\n\nWe hire two engineers in 2025.\n\n## Risks\n\nHiring is slow.\n';

    const { ctx, created, token } = await documentIn('suggesting', content);
    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: '2025', replace: '2026' },
      ctx,
    )) as Proposed;

    inMode(ctx, created.id, 'editing');
    await tool('artifact_write')({ id: created.id, baseRevision: 2, content: added }, ctx);

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(200);
    expect((await stored(created.id)).content).toBe(
      '# Plan\n\nWe ship the beta in 2026.\n\nWe hire two engineers in 2025.\n\n## Risks\n\nHiring is slow.\n',
    );
  });

  it("a person's save that adds a similar line above a suggestion keeps it on its own text", async () => {
    const content = 'Intro.\n\nWe ship in 2025.\n';
    const { ctx, created, token } = await documentIn('suggesting', content);
    const { suggestions } = (await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: '2025', replace: '2026' },
      ctx,
    )) as Proposed;

    const saved = await rest('PATCH', `/${created.id}`, token, {
      content: 'Intro.\n\nWe hire in 2025.\n\nWe ship in 2025.\n',
      revision: 2,
    });

    expect(saved.status).toBe(200);

    const accept = await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect(accept.status).toBe(200);
    expect((await stored(created.id)).content).toBe(
      'Intro.\n\nWe hire in 2025.\n\nWe ship in 2026.\n',
    );
  });

  it('lands on the second of two identical table rows and never on the first', async () => {
    const content = '| a | b |\n| --- | --- |\n| x | y |\n| x | y |\n';
    const next = '| a | b |\n| --- | --- |\n| x | y |\n| x | z |\n';
    const { ctx, created, token } = await documentIn('suggesting', content);

    const { suggestions } = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: next },
      ctx,
    )) as Proposed;

    for (const id of suggestions) {
      await rest('POST', `/${created.id}/suggestions/${id}/accept`, token);
    }

    expect((await stored(created.id)).content).toBe(next);
  });

  it('text that crosses formatting in the source is refused by artifact_edit, and a rewrite of it covers the whole line', async () => {
    const content = 'The **quick** [fox](https://a.test) jumps.\n';
    const { ctx, created, token } = await documentIn('suggesting', content);

    await expect(
      tool('artifact_edit')(
        { id: created.id, baseRevision: 1, find: 'quick fox', replace: 'slow fox' },
        ctx,
      ),
    ).rejects.toThrow(/matched nothing/);

    const { suggestions } = (await tool('artifact_write')(
      { id: created.id, baseRevision: 1, content: 'The slow fox jumps.\n' },
      ctx,
    )) as Proposed;

    const [suggestion] = (await stored(created.id)).suggestions ?? [];

    expect(suggestion?.anchor.quote).toBe(content);

    await rest('POST', `/${created.id}/suggestions/${suggestions[0]}/accept`, token);

    expect((await stored(created.id)).content).toBe('The slow fox jumps.\n');
  });

  it("uses the person's saved mode when the message sent none, and the sent mode over it", async () => {
    const { token, ctx, created } = await documentIn('editing', 'Alpha.\n');

    const saved = await booted.frogbot.handleRequest(
      new Request(
        `http://localhost/api/payload-preferences/${artifactModePreferenceKey(created.id)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `JWT ${token}` },
          body: JSON.stringify({ value: 'suggesting' }),
        },
      ),
    );

    expect(saved.status).toBe(200);

    const sent = await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'Alpha', replace: 'Beta' },
      ctx,
    );

    expect(sent).not.toHaveProperty('suggestions');

    delete ctx.req.context[ARTIFACT_MODES_CONTEXT_KEY];

    const preferred = await tool('artifact_edit')(
      { id: created.id, baseRevision: 2, find: 'Beta', replace: 'Gamma' },
      ctx,
    );

    expect(preferred).toMatchObject({ suggestions: [expect.any(String)] });

    inMode(ctx, created.id, 'no-such-mode');

    const unknown = await tool('artifact_edit')(
      { id: created.id, baseRevision: 3, find: '\n', replace: '!\n' },
      ctx,
    );

    expect(unknown).not.toHaveProperty('suggestions');
  });

  it('artifact_read gives the mode, what writes do, and the open suggestions', async () => {
    const { ctx, created } = await documentIn('suggesting', 'Alpha beta.\n');

    await tool('artifact_edit')(
      { id: created.id, baseRevision: 1, find: 'beta', replace: 'BETA' },
      ctx,
    );

    const read = await tool('artifact_read')({ id: created.id }, ctx);

    expect(read).toMatchObject({
      content: 'Alpha beta.\n',
      mode: 'suggesting',
      edits: expect.stringMatching(/suggestions/),
      suggestions: [{ author: 'agent', quote: 'beta', change: 'BETA' }],
    });
  });
});
