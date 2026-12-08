import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DriveBrowseResult } from '@frogbotai/plugin-drive';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import { canRead, type DriveUser, file, share, signUp } from '../shared.js';
import { resolverCalls } from './config.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive with an async roles resolver', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let sam: DriveUser;

  beforeAll(async () => {
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted.shutdown();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    ana = await signUp(booted, 'ana');
    sam = await signUp(booted, 'sam', ['sales']);
  });

  it('gives a role share to the people the resolver names', async () => {
    const doc = await file(booted, ana, { name: 'q3.txt' });

    await share(booted, ana, { kind: 'file', id: doc.id }, [
      { to: 'role', role: 'sales', level: 'view' },
    ]);

    expect(await canRead(booted, sam, 'files', doc.id)).toBe(true);

    const listed = await booted.restClient.get<{ docs: { id: unknown }[] }>('/api/files', {
      headers: sam.headers,
    });

    expect(listed.status).toBe(200);
    expect(listed.body.docs.map(({ id }) => id)).toEqual([doc.id]);

    const shared = await booted.restClient.get<DriveBrowseResult>('/api/drive/browse?view=shared', {
      headers: sam.headers,
    });

    expect(shared.status).toBe(200);
    expect(shared.body.items.map(({ id }) => id)).toEqual([doc.id]);
  });

  it('runs the resolver once per request, however many items Drive checks', async () => {
    for (const name of ['a.txt', 'b.txt', 'c.txt']) await file(booted, ana, { name });

    resolverCalls.count = 0;

    const shared = await booted.restClient.get<DriveBrowseResult>('/api/drive/browse?view=shared', {
      headers: sam.headers,
    });

    expect(shared.status).toBe(200);
    expect(resolverCalls.count).toBe(1);
  });

  it("sends the resolver's listed roles in the client config, and drops the rest", async () => {
    const config = await booted.restClient.get<{ roles: string[] }>('/api/drive/config', {
      headers: sam.headers,
    });

    expect(config.status).toBe(200);
    expect(config.body.roles).toEqual(['sales']);
  });
});
