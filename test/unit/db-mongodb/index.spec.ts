import { describe, expect, it } from 'vitest';

import { mongooseAggregateAdapter } from '../../../packages/db-mongodb/src/aggregate/index.js';
import { mongooseAdapter } from '../../../packages/db-mongodb/src/index';

describe('@frogbotai/db-mongodb exports', () => {
  it('declares the MongoDB aggregate adapter', () => {
    expect(mongooseAdapter({ url: 'mongodb://localhost/test' }).aggregate).toBe(
      mongooseAggregateAdapter,
    );
  });
});
