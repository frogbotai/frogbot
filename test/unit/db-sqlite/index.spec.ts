import { describe, expect, it, vi } from 'vitest';

import { sql, sqliteAdapter } from '../../../packages/db-sqlite/src/index';
import { sqliteAggregateAdapter } from '../../../packages/frogbot/src/exports/aggregate.js';
import { sqliteSearchAdapter } from '../../../packages/frogbot/src/exports/search.js';

vi.mock('frogbot/internal', () => import('../../../packages/frogbot/src/exports/internal.js'));
vi.mock('frogbot/aggregate', () => import('../../../packages/frogbot/src/exports/aggregate.js'));
vi.mock('frogbot/search', () => import('../../../packages/frogbot/src/exports/search.js'));

describe('@frogbotai/db-sqlite exports', () => {
  it('exports sqliteAdapter as a function', () => {
    expect(typeof sqliteAdapter).toBe('function');
  });

  it('exports sql for generated migrations', () => {
    expect(sql).toBeDefined();
  });

  it('declares the SQLite search adapter', () => {
    expect(sqliteAdapter({ client: { url: ':memory:' } }).search).toBe(sqliteSearchAdapter);
  });

  it('declares the SQLite aggregate adapter', () => {
    expect(sqliteAdapter({ client: { url: ':memory:' } }).aggregate).toBe(sqliteAggregateAdapter);
  });
});
