import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import { signIn } from './harness.js';
import {
  companiesSlug,
  exportsDir,
  hiddenCompanyName,
  importsDir,
  notesSlug,
  usersSlug,
} from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Session = Awaited<ReturnType<typeof signIn>>;

describe('exports of versioned collections without drafts', () => {
  let booted: BootedFrogBot;
  let ana: Session;
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'frogbot-export-spec-'));
    vi.stubEnv('TMPDIR', tempDir);
    booted = await bootFrogBot(dirname, 'plugin-import-export-export');
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');

    ana = await signIn(booted, 'ana@export.test');
  });

  afterAll(async () => {
    await booted.shutdown();
    vi.unstubAllEnvs();
    await rm(importsDir, { recursive: true, force: true });
    await rm(tempDir, { recursive: true, force: true });
  });

  async function savedFile(saved: object) {
    const { filename, filesize } = saved as { filename: string; filesize: number };
    const content = await readFile(path.join(exportsDir, filename));

    expect(content).toHaveLength(filesize);

    return content.toString();
  }

  function download(collectionSlug: string, format = 'csv') {
    return booted.restClient.post<unknown>(
      '/api/exports/download',
      { data: { collectionSlug, format } },
      { headers: ana.headers, signal: AbortSignal.timeout(10_000) },
    );
  }

  it('downloads a CSV of every document', async () => {
    await booted.frogbot.create({
      collection: companiesSlug,
      data: { name: 'Globex' },
      overrideAccess: true,
    });

    const { body, status } = await download(companiesSlug);

    expect(status).toBe(200);
    expect(String(body)).toContain('Globex');
  });

  it('saves an export that runs at once', async () => {
    await booted.frogbot.create({
      collection: notesSlug,
      data: { title: 'Kickoff' },
      overrideAccess: true,
    });

    const saved = await booted.frogbot.create({
      collection: 'exports',
      data: { collectionSlug: notesSlug, format: 'json' },
      user: ana.user,
      overrideAccess: false,
    } as never);

    expect(saved).toMatchObject({ collectionSlug: notesSlug });
    expect(await savedFile(saved)).toMatch(/^\[\{.*"title":"Kickoff".*\}\]$/);
    expect(await readdir(tempDir)).toEqual([]);
  });

  it('saves a queued export of the rows its user can read', async () => {
    for (const name of ['Globex', hiddenCompanyName, 'Initech']) {
      await booted.frogbot.create({
        collection: companiesSlug,
        data: { name },
        overrideAccess: true,
      });
    }

    const { id } = await booted.frogbot.create({
      collection: 'exports',
      data: { collectionSlug: companiesSlug, fields: ['name'], format: 'csv', sort: 'name' },
      user: ana.user,
      overrideAccess: false,
    } as never);

    await booted.frogbot.jobs.run({ overrideAccess: true });

    const saved = await booted.frogbot.findByID({
      collection: 'exports',
      id,
      overrideAccess: true,
    } as never);

    expect(await savedFile(saved)).toBe('\uFEFFname\nGlobex\nInitech\n');
    expect(await readdir(tempDir)).toEqual([]);
  });

  it('previews the rows an export will hold', async () => {
    await booted.frogbot.create({
      collection: companiesSlug,
      data: { name: 'Globex' },
      overrideAccess: true,
    });

    const { body, status } = await booted.restClient.post<unknown>(
      '/api/exports/export-preview',
      { collectionSlug: companiesSlug, format: 'csv' },
      { headers: ana.headers, signal: AbortSignal.timeout(10_000) },
    );

    expect(status).toBe(200);
    expect(JSON.stringify(body)).toContain('Globex');
  });

  it('tells a signed-out download to sign in', async () => {
    const { body, status } = await booted.restClient.post<{ code?: string; hint?: string }>(
      '/api/exports/download',
      { data: { collectionSlug: companiesSlug, format: 'csv' } },
      { signal: AbortSignal.timeout(10_000) },
    );

    expect(status).toBe(401);
    expect(body).toMatchObject({ code: 'auth.unauthenticated' });
    expect(body.hint).toContain('Sign in');
  });

  it('refuses to download a collection the export collection does not serve', async () => {
    const { body, status } = await download(usersSlug);

    expect(status).toBe(400);
    expect(JSON.stringify(body)).not.toContain('ana@export.test');
  });
});
