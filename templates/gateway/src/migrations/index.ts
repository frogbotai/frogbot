import * as migration_20261225_070017_initial from './20261225_070017_initial';

export const migrations = [
  {
    up: migration_20261225_070017_initial.up,
    down: migration_20261225_070017_initial.down,
    name: '20261225_070017_initial',
  },
];
