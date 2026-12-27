import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { BasePayload } from 'payload';
import { afterAll, expect, it } from 'vitest';

const dirname = path.dirname(fileURLToPath(import.meta.url));
let payload: BasePayload | undefined;

afterAll(async () => {
  await payload?.destroy();
});

it('a collection write works before FrogBot starts, as under frogbot migrate', async () => {
  const mod = await import(pathToFileURL(path.join(dirname, 'config.ts')).href);
  const config = await mod.default;
  payload = new BasePayload();
  await payload.init({ config: await config._internal.payloadConfig, disableOnInit: true });

  const doc = await payload.create({
    collection: 'notes',
    data: { title: 'a' },
    overrideAccess: true,
  });

  expect(doc.title).toBe('a');
});
