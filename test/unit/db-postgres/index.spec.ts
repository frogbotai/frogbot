import { describe, expect, it, vi } from 'vitest';

import { postgresAdapter } from '../../../packages/db-postgres/src/index';
import { postgresAggregateAdapter } from '../../../packages/frogbot/src/exports/aggregate.js';
import { postgresSearchAdapter } from '../../../packages/frogbot/src/exports/search.js';

vi.mock('frogbot/internal', () => import('../../../packages/frogbot/src/exports/internal.js'));
vi.mock('frogbot/aggregate', () => import('../../../packages/frogbot/src/exports/aggregate.js'));
vi.mock('frogbot/search', () => import('../../../packages/frogbot/src/exports/search.js'));

describe('@frogbotai/db-postgres exports', () => {
  it('declares the Postgres search adapter', () => {
    expect(postgresAdapter({ pool: {} }).search).toBe(postgresSearchAdapter);
  });

  it('declares the Postgres aggregate adapter', () => {
    expect(postgresAdapter({ pool: {} }).aggregate).toBe(postgresAggregateAdapter);
  });
});
