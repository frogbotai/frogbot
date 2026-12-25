import { describe, expect, it } from 'vitest';

import { postgresAdapter } from '../../../packages/db-postgres/src/index';
import { postgresAggregateAdapter } from '../../../packages/frogbot/src/exports/aggregate.js';
import { postgresSearchAdapter } from '../../../packages/frogbot/src/exports/search.js';

describe('@frogbotai/db-postgres exports', () => {
  it('exports postgresAdapter as a function', () => {
    expect(typeof postgresAdapter).toBe('function');
  });

  it('declares the Postgres search adapter', () => {
    expect(postgresAdapter({ pool: {} }).search).toBe(postgresSearchAdapter);
  });

  it('declares the Postgres aggregate adapter', () => {
    expect(postgresAdapter({ pool: {} }).aggregate).toBe(postgresAggregateAdapter);
  });
});
