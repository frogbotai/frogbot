import { describe, expect, it } from 'vitest';

import { vercelPostgresAdapter } from '../../../packages/db-vercel-postgres/src/index';
import { postgresAggregateAdapter } from '../../../packages/frogbot/src/exports/aggregate.js';
import { postgresSearchAdapter } from '../../../packages/frogbot/src/exports/search.js';

describe('@frogbotai/db-vercel-postgres exports', () => {
  it('exports vercelPostgresAdapter as a function', () => {
    expect(typeof vercelPostgresAdapter).toBe('function');
  });

  it('declares the Postgres search adapter', () => {
    expect(vercelPostgresAdapter({ pool: {} }).search).toBe(postgresSearchAdapter);
  });

  it('declares the Vercel Postgres aggregate adapter', () => {
    expect(vercelPostgresAdapter({ pool: {} }).aggregate).toBe(postgresAggregateAdapter);
  });
});
