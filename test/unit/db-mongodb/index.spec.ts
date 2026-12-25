import { describe, expect, it, vi } from 'vitest';

import { mongooseAggregateAdapter } from '../../../packages/db-mongodb/src/aggregate/index.js';
import { mongooseAdapter } from '../../../packages/db-mongodb/src/index';

vi.mock('frogbot/internal', () => import('../../../packages/frogbot/src/exports/internal.js'));

describe('@frogbotai/db-mongodb exports', () => {
  it('declares the MongoDB aggregate adapter', () => {
    expect(mongooseAdapter({ url: 'mongodb://localhost/test' }).aggregate).toBe(
      mongooseAggregateAdapter,
    );
  });
});
