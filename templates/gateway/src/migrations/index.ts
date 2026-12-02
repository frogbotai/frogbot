import * as migration_20261201_151816_initial from './20261201_151816_initial';

export const migrations = [
  {
    up: migration_20261201_151816_initial.up,
    down: migration_20261201_151816_initial.down,
    name: '20261201_151816_initial',
  },
];
