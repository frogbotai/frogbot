import { describe, expect, it } from 'vitest';

import { buildConfig } from '../../../../packages/frogbot/src/config/build.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';
import { getPayloadConfig } from '../../../../packages/frogbot/src/exports/internal.js';

async function collectionQueryWidget() {
  const config = await buildConfig({
    secret: 'test-secret',
    db: { defaultIDType: 'number', init: () => ({}) } as unknown as FrogBotConfig['db'],
    typescript: { autoGenerate: false },
    collections: [{ slug: 'users', auth: true, fields: [{ name: 'name', type: 'text' }] }],
  });

  const payloadConfig = await getPayloadConfig(config);

  return payloadConfig.admin.dashboard?.widgets.find(({ slug }) => slug === 'collection-query');
}

describe('collection-query widget fields', () => {
  it('declares data.fields, so the dashboard keeps it when it strips undeclared widget data', async () => {
    const widget = await collectionQueryWidget();
    const field = widget?.fields?.find(
      (candidate) => 'name' in candidate && candidate.name === 'fields',
    );

    expect(field).toMatchObject({ type: 'text', hasMany: true, admin: { hidden: true } });
  });

  it('keeps the widget fields Payload declares', async () => {
    const widget = await collectionQueryWidget();
    const names = widget?.fields?.flatMap((field) => ('name' in field ? [field.name] : []));

    expect(names).toEqual(expect.arrayContaining(['relatedCollection', 'sortField', 'fields']));
  });
});
