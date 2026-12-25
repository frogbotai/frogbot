import * as migration_20261225_051147_initial from './20261225_051147_initial';

export const migrations = [
  {
    up: migration_20261225_051147_initial.up,
    down: migration_20261225_051147_initial.down,
    name: '20261225_051147_initial',
  },
];
