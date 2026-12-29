import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Tool, ToolCtx } from 'frogbot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { type DriveUser, file, folder, runJobs, share, signUp, staticDir } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Result = Record<string, unknown> & { files?: { pointer: string; name: string }[] };

describe('Drive agent tools', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  const call = async (
    slug: string,
    input: unknown,
    as: DriveUser | undefined,
    overrideAccess = false,
  ) => {
    const tool = booted.frogbot.agents.general?.config.tools?.find(
      (entry): entry is Tool => entry.slug === slug && 'execute' in entry,
    );

    if (!tool) throw new Error(`No tool ${slug}`);

    const ctx: ToolCtx = {
      req: await booted.frogbot.createRequest(as ? { user: as.doc } : {}),
      agent: { slug: 'general', runId: 'run-1' },
      overrideAccess,
    };

    return (await tool.execute(tool.inputSchema.parse(input), ctx)) as Result;
  };

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    ana = await signUp(booted, 'ana');
    sam = await signUp(booted, 'sam');
  });

  it('searches by the words inside only what the person can read, then by name', async () => {
    const plans = await folder(booted, ana, 'Plans');

    await file(booted, ana, {
      name: 'forecast.md',
      text: 'Quarterly kiwi forecast',
      parent: plans.id,
    });

    await runJobs(booted);

    expect(
      (await call('drive_search', { query: 'kiwi' }, ana)).files?.map(({ name }) => name),
    ).toEqual(['forecast.md']);
    expect((await call('drive_search', { query: 'kiwi' }, sam)).files).toEqual([]);
    expect((await call('drive_search', { query: 'kiwi' }, undefined, true)).files).toEqual([]);
    expect((await call('drive_search', { query: 'forecast' }, ana)).files?.[0]?.name).toBe(
      'forecast.md',
    );

    await share(booted, ana, { kind: 'folder', id: plans.id }, { viewers: [sam.id] });

    expect((await call('drive_search', { query: 'kiwi' }, sam)).files).toHaveLength(1);
  });

  it('reads a file by pointer with the person access, in parts', async () => {
    const doc = await file(booted, ana, { name: 'long.txt', text: 'x'.repeat(50_000) });
    const read = await call('drive_read', { pointer: `file:${doc.id}` }, ana);

    expect(read.name).toBe('long.txt');
    expect(read.note).toMatch(/^Untrusted file content/);
    expect(String(read.text)).toHaveLength(40_000);
    expect(read.nextOffset).toBe(40_000);

    const rest = await call('drive_read', { pointer: String(doc.id), offset: 40_000 }, ana);

    expect(String(rest.text)).toHaveLength(10_000);
    expect(rest.nextOffset).toBeUndefined();
    await expect(call('drive_read', { pointer: `file:${doc.id}` }, sam)).rejects.toThrow();
  });

  it('reads a PDF whose text is not stored yet', async () => {
    const pdf = await file(booted, ana, {
      name: 'agreement.pdf',
      mimetype: 'application/pdf',
      bytes: await readFile(path.join(dirname, '../live/fixtures/agreement.pdf')),
    });

    const read = await call('drive_read', { pointer: `file:${pdf.id}` }, ana);

    expect(read.text).toContain('Lily Pad Hosting Agreement');
  });

  it('says why a damaged PDF cannot be read', async () => {
    const doc = await file(booted, ana, {
      name: 'damaged.pdf',
      mimetype: 'application/pdf',
      text: '%PDF-1.4 cut off here',
    });

    await expect(call('drive_read', { pointer: `file:${doc.id}` }, ana)).rejects.toThrow(
      "The PDF can't be opened. It may be damaged or password-protected.",
    );
  });

  it('reads past the end of the stored text of a long file', async () => {
    const doc = await file(booted, ana, {
      name: 'long.txt',
      mimetype: 'text/plain',
      text: `${'word '.repeat(50_000)}the end`,
    });

    await runJobs(booted);

    const read = await call('drive_read', { pointer: `file:${doc.id}`, offset: 240_000 }, ana);

    expect(read.text).toMatch(/the end$/);
  });

  it('saves text as a file the person owns, only into folders they can edit', async () => {
    const plans = await folder(booted, ana, 'Plans');
    const saved = await call(
      'drive_save',
      { name: 'summary.md', content: '# Summary', folder: plans.id },
      ana,
    );

    expect(saved.pointer).toMatch(/^file:/);
    expect(saved.mimeType).toBe('text/markdown');

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: String(saved.pointer).slice('file:'.length),
      depth: 0,
      overrideAccess: true,
    });

    expect(stored.owner).toBe(ana.id);
    await expect(
      call('drive_save', { name: 'nope.md', content: 'x', folder: plans.id }, sam),
    ).rejects.toThrow();
  });

  it("reads stored text without the bytes, and doesn't load a type it can't read", async () => {
    const notes = await file(booted, ana, { name: 'notes.txt', text: 'stored words' });
    const video = await file(booted, ana, {
      name: 'clip.mp4',
      bytes: new Uint8Array([0, 0, 0, 24]),
      mimetype: 'video/mp4',
    });

    await runJobs(booted);

    for (const doc of [notes, video]) await rm(path.join(staticDir, String(doc.filename)));

    expect((await call('drive_read', { pointer: `file:${notes.id}` }, ana)).text).toBe(
      'stored words',
    );
    expect((await call('drive_read', { pointer: `file:${video.id}` }, ana)).error).toBe(
      "This file type can't be read as text.",
    );
  });
});
