import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { versionConflict } from '../../../../packages/frogbot/src/artifacts/collection.js';
import {
  artifactTools,
  replaceText,
  updateChatArtifact,
} from '../../../../packages/frogbot/src/artifacts/tools.js';
import type { AnyArtifactKind } from '../../../../packages/frogbot/src/artifacts/types.js';
import type { ToolCtx } from '../../../../packages/frogbot/src/tools/types.js';

const deck: AnyArtifactKind = {
  slug: 'deck',
  label: 'Deck',
  component: 'x#Deck',
  content: z.string(),
  toModel: (content) => `compact:${String(content).length}`,
} as AnyArtifactKind;

const stored = {
  id: 7,
  kind: 'deck',
  title: 'Deck',
  chat: 1,
  content: 'raw secret layout',
  revision: 3,
  updatedBy: 'person',
};

function ctxWith(update: () => Promise<unknown>): ToolCtx {
  return {
    req: { frogbot: { findByID: () => Promise.resolve(stored), update } },
    agent: { slug: 'general', runId: 'r', chatId: 1 },
    overrideAccess: false,
  } as unknown as ToolCtx;
}

function tool(slug: string) {
  const found = artifactTools([deck]).find((candidate) => candidate.slug === slug);

  return (input: unknown, ctx: ToolCtx) =>
    (found as { execute: (input: unknown, ctx: ToolCtx) => Promise<unknown> }).execute(input, ctx);
}

describe('artifact tool conflicts', () => {
  it('a version_conflict from a write passes the latest content through the kind’s toModel', async () => {
    const save = vi.fn(() => Promise.reject(versionConflict(stored as never)));

    expect(
      await tool('artifact_write')({ id: 7, baseRevision: 3, content: 'mine' }, ctxWith(save)),
    ).toMatchObject({ code: 'version_conflict', latestContent: 'compact:17' });
    expect(save).toHaveBeenCalledOnce();
  });

  it('a stale artifact_write answers with the conflict before it checks the content', async () => {
    const save = vi.fn(() => Promise.reject(new Error('unreachable')));

    expect(
      await tool('artifact_write')({ id: 7, baseRevision: 2, content: 5 }, ctxWith(save)),
    ).toMatchObject({ code: 'version_conflict', latestContent: 'compact:17' });
    expect(save).not.toHaveBeenCalled();
  });

  it('a stale artifact_edit passes the latest content through the kind’s toModel', async () => {
    const ctx = ctxWith(() => Promise.reject(new Error('unreachable')));

    expect(
      await tool('artifact_edit')({ id: 7, baseRevision: 2, find: 'raw', replace: 'x' }, ctx),
    ).toMatchObject({ code: 'version_conflict', latestContent: 'compact:17' });
  });

  it('a stale base revision never calls update', async () => {
    const update = vi.fn();
    const ctx = ctxWith(() => Promise.reject(new Error('unreachable')));

    expect(await updateChatArtifact(ctx, deck, { id: 7, baseRevision: 2, update })).toMatchObject({
      code: 'version_conflict',
      latestContent: 'compact:17',
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('refuses to update an artifact of another kind', async () => {
    const update = vi.fn();
    const ctx = ctxWith(() => Promise.reject(new Error('unreachable')));
    const notes: AnyArtifactKind = { ...deck, slug: 'notes' };

    await expect(
      updateChatArtifact(ctx, notes, { id: 7, baseRevision: 3, update }),
    ).rejects.toThrow("Artifact 7 is a 'deck' artifact, not 'notes'.");
    expect(update).not.toHaveBeenCalled();
  });

  it('takes an artifact pointer as the id, and refuses another kind of pointer', async () => {
    const ctx = ctxWith(() => Promise.reject(new Error('unreachable')));

    expect(await tool('artifact_read')({ id: 'artifact:7' }, ctx)).toMatchObject({ id: 7 });
    await expect(tool('artifact_read')({ id: 'asset:7' }, ctx)).rejects.toThrow();
  });
});

describe('replaceText', () => {
  it('replaces one exact match, and every match with `all`', () => {
    expect(replaceText('a b', { find: 'a', replace: '$&' })).toBe('$& b');
    expect(replaceText('a a', { find: 'a', replace: 'b', all: true })).toBe('b b');
  });

  it.each(['', 'x'])('refuses to find %j, which matches nothing', (find) => {
    expect(() => replaceText('ab', { find, replace: '-', all: true })).toThrow('matched nothing');
  });

  it('refuses more than one match without `all`', () => {
    expect(() => replaceText('a a', { find: 'a', replace: 'b' })).toThrow('matched 2 times');
  });
});
