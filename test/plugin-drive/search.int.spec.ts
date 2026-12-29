import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { docxFile } from '../__helpers/shared/office.js';
import { type DriveUser, file, folder, runJobs, share, signUp } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('Drive search', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  const search = async (as: DriveUser, text: string) => {
    const { hits } = await booted.frogbot.search({
      collection: 'files',
      index: 'content',
      query: { text },
      req: await booted.frogbot.createRequest({ user: as.doc }),
      overrideAccess: false,
    });

    return hits.map(({ doc }) => (doc as { filename?: string }).filename);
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

  it('finds a Word file by its text only for people who can read it', async () => {
    const box = await folder(booted, ana, 'Plans');
    const doc = await file(booted, ana, {
      name: 'forecast.docx',
      mimetype: DOCX,
      bytes: docxFile({ body: '<w:p><w:r><w:t>Quarterly pineapple forecast</w:t></w:r></w:p>' }),
      parent: box.id,
    });

    await runJobs(booted);

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: doc.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(String(stored.text)).toContain('Quarterly pineapple forecast');
    expect(await search(ana, 'pineapple')).toEqual([doc.filename]);
    expect(await search(sam, 'pineapple')).toEqual([]);

    await share(booted, ana, { kind: 'folder', id: box.id }, { viewers: [sam.id] });

    expect(await search(sam, 'pineapple')).toEqual([doc.filename]);
  });

  it('finds a PDF by a word inside it', async () => {
    const doc = await file(booted, ana, {
      name: 'agreement.pdf',
      mimetype: 'application/pdf',
      bytes: await readFile(path.join(dirname, '../live/fixtures/agreement.pdf')),
    });

    await runJobs(booted);

    expect(await search(ana, 'Hosting')).toEqual([doc.filename]);
    expect(await search(sam, 'Hosting')).toEqual([]);
  });

  it('keeps a file with a long text editable', async () => {
    const doc = await file(booted, ana, {
      name: 'long.txt',
      mimetype: 'text/plain',
      text: 'word '.repeat(50_000),
    });

    await runJobs(booted);

    const renamed = await booted.restClient.patch(
      `/api/files/${doc.id}`,
      { name: 'renamed' },
      { headers: ana.headers },
    );

    expect(renamed.status).toBe(200);
  });

  it('logs a damaged PDF and leaves it without text', async () => {
    const warn = vi.spyOn(booted.frogbot.logger, 'warn');
    const doc = await file(booted, ana, {
      name: 'damaged.pdf',
      mimetype: 'application/pdf',
      text: '%PDF-1.4 cut off here',
    });

    await runJobs(booted);

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: doc.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(stored.text ?? null).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ file: doc.id }),
      "[plugin-drive] Could not read a file's text",
    );

    warn.mockRestore();
  });

  it('extracts plain text files too, and leaves files it cannot read without text', async () => {
    const notes = await file(booted, ana, {
      name: 'notes.md',
      mimetype: 'text/markdown',
      text: '# Mango plan',
    });

    const image = await file(booted, ana, {
      name: 'dot.bin',
      mimetype: 'application/octet-stream',
      bytes: new Uint8Array([0, 1, 2, 3]),
    });

    await runJobs(booted);

    expect(await search(ana, 'mango')).toEqual([notes.filename]);

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: image.id,
      depth: 0,
      overrideAccess: true,
    });

    expect(stored.text ?? null).toBeNull();
  });
});
