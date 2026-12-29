import * as migration_20261225_070017_initial from './20261225_070017_initial';
import * as migration_20261229_030729_stop_requested_at from './20261229_030729_stop_requested_at';

export const migrations = [
  {
    up: migration_20261225_070017_initial.up,
    down: migration_20261225_070017_initial.down,
    name: '20261225_070017_initial',
  },
  {
    up: migration_20261229_030729_stop_requested_at.up,
    down: migration_20261229_030729_stop_requested_at.down,
    name: '20261229_030729_stop_requested_at',
  },
];
