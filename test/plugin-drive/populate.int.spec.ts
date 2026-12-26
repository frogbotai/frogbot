import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GRAPHQL_POST } from '@frogbotai/next/routes';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../__helpers/shared/clearAndSeed/index.js';
import config from './config.js';
import { type Doc, type DriveUser, file, runJobs, signUp } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

type Report = Doc & {
  files: Doc[];
  digest?: string;
  fileTexts: string[];
  mixed: { relationTo: string; value: Doc }[];
  parent: Report;
};

describe('Files populated in other records', () => {
  let booted: BootedFrogBot;
  let ana: DriveUser;
  let kept: Doc;
  let report: Doc;

  const read = async (query: string) => {
    const { body } = await booted.restClient.get<Report>(`/api/reports/${report.id}?${query}`, {
      headers: ana.headers,
    });

    return body;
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
    kept = await file(booted, ana, { name: 'kept.txt', text: 'pineapple forecast' });
    const trashed = await file(booted, ana, { name: 'trashed.txt', text: 'old forecast' });

    await runJobs(booted);

    const data = {
      files: [kept.id, trashed.id],
      mixed: [
        { relationTo: 'files', value: kept.id },
        { relationTo: 'files', value: trashed.id },
        { relationTo: 'users', value: ana.id },
      ],
    };

    const parent = await booted.frogbot.create({
      collection: 'reports',
      data,
      overrideAccess: true,
    });

    report = await booted.frogbot.create({
      collection: 'reports',
      data: { ...data, parent: parent.id },
      overrideAccess: true,
    });

    await booted.frogbot.update({
      collection: 'files',
      id: trashed.id,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
    });
  });

  it('leaves out only the stored text, at every depth, and keeps trashed files out', async () => {
    const { body: direct } = await booted.restClient.get<Doc>(`/api/files/${kept.id}?depth=0`, {
      headers: ana.headers,
    });

    expect(direct.text).toBe('pineapple forecast');

    const { files, mixed, parent } = await read('depth=2');
    const { text: _, ...rest } = direct;

    for (const doc of [files[0], mixed[0].value, parent.files[0], parent.mixed[0].value]) {
      expect(doc).not.toHaveProperty('text');
      expect(Object.keys(doc).sort()).toEqual(Object.keys(rest).sort());
      expect(doc).toMatchObject({ id: kept.id, filename: rest.filename, url: rest.url });
    }

    expect(files).toHaveLength(1);
    expect(parent.files).toHaveLength(1);
    expect(mixed).toMatchObject([
      { value: { id: kept.id } },
      { relationTo: 'users', value: { email: ana.email } },
    ]);
  });

  it('returns the text when a read asks for it', async () => {
    const { files } = await read('depth=1&populate[files][text]=true');

    expect(files).toMatchObject([{ id: kept.id, text: 'pineapple forecast' }]);
    expect((await read('depth=1')).fileTexts).toContain('pineapple forecast');

    const response = await GRAPHQL_POST(config)(
      new Request(`${booted.baseUrl}/api/graphql`, {
        method: 'POST',
        headers: { ...ana.headers, 'content-type': 'application/json' },
        body: JSON.stringify({
          query: `{ Report(id: ${JSON.stringify(report.id)}) { files { text } } }`,
        }),
      }),
    );

    const { data } = (await response.json()) as { data: { Report: { files: { text: string }[] } } };

    expect(data.Report.files[0]).toEqual({ text: 'pineapple forecast' });
  });

  it('keeps the text for server code, also while it answers a REST request', async () => {
    const local = (await booted.frogbot.findByID({
      collection: 'reports',
      id: report.id,
      depth: 1,
      overrideAccess: true,
    })) as unknown as Report;

    expect(local.files).toMatchObject([{ id: kept.id, text: 'pineapple forecast' }]);

    const { digest, files } = await read(`depth=1&digest=${report.id}`);

    expect(digest).toBe('pineapple forecast');
    expect(files).toHaveLength(1);
    expect(files[0]).not.toHaveProperty('text');
  });

  it('leaves the text out of the answer to a save and of versions', async () => {
    const { body: saved } = await booted.restClient.patch<{ doc: Report }>(
      `/api/reports/${report.id}?depth=1`,
      { files: [kept.id] },
      { headers: ana.headers },
    );

    expect(saved.doc.files).toMatchObject([{ id: kept.id, filename: 'kept.txt' }]);

    const { body: versions } = await booted.restClient.get<{ docs: { version: Report }[] }>(
      `/api/reports/versions?depth=1&where[parent][equals]=${report.id}`,
      { headers: ana.headers },
    );

    expect(versions.docs[0].version.files).toMatchObject([{ id: kept.id }]);
    expect(JSON.stringify([saved.doc.files, versions.docs[0].version.files])).not.toContain(
      'pineapple',
    );
  });

  it('gives only the id of a file the person may not read', async () => {
    const sam = await signUp(booted, 'sam');

    const { body } = await booted.restClient.get<{ files: unknown }>(
      `/api/reports/${report.id}?depth=1`,
      { headers: sam.headers },
    );

    expect(body.files).toContain(kept.id);
    expect(JSON.stringify(body)).not.toContain('pineapple');
  });
});
