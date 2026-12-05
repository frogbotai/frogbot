import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { bootFrogBot } from '../../__helpers/shared/bootFrogBot.js';
import { clearAndSeed } from '../../__helpers/shared/clearAndSeed/index.js';
import type { StubEmbeddingModel } from '../../__helpers/shared/StubEmbeddingModel.js';
import { startStubEmbeddingModel } from '../../__helpers/shared/StubEmbeddingModel.js';
import { file, runJobs, signUp } from '../shared.js';
import { dimensions, modelPort } from './shared.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Drive text with embedFrom', () => {
  let booted: BootedFrogBot;
  let model: StubEmbeddingModel;

  beforeAll(async () => {
    model = await startStubEmbeddingModel({ dimensions, port: modelPort });
    booted = await bootFrogBot(dirname);
  });

  afterAll(async () => {
    await booted?.shutdown();
    await model?.close();
  });

  beforeEach(async () => {
    await clearAndSeed(booted.frogbot, 'empty');
    model.reset();
  });

  it("embeds a file's extracted text into its embedFrom field", async () => {
    const ana = await signUp(booted, 'ana');
    const doc = await file(booted, ana, { name: 'plan.txt', text: 'quarterly mango plan' });

    await runJobs(booted);

    const stored = await booted.frogbot.findByID({
      collection: 'files',
      id: doc.id,
      depth: 0,
      overrideAccess: true,
      showHiddenFields: true,
    });

    expect(model.requests.map(({ input }) => input.join(''))).toEqual(['quarterly mango plan']);
    expect(stored.embedding).toHaveLength(dimensions);
  });
});
