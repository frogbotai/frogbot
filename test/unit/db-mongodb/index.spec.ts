import { describe, expect, it } from 'vitest';

import { mongooseAggregateAdapter } from '../../../packages/db-mongodb/src/aggregate/index.js';
import { compatibilityOptions, mongooseAdapter } from '../../../packages/db-mongodb/src/index';

describe('@frogbotai/db-mongodb exports', () => {
  it('exports mongooseAdapter as a function', () => {
    expect(typeof mongooseAdapter).toBe('function');
  });

  it('declares the MongoDB aggregate adapter', () => {
    expect(mongooseAdapter({ url: 'mongodb://localhost/test' }).aggregate).toBe(
      mongooseAggregateAdapter,
    );
  });

  it('exports the recommended settings for other MongoDB implementations', () => {
    expect(compatibilityOptions.firestore).toMatchObject({ ensureIndexes: false });
  });
});
