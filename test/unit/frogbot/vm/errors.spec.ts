import { describe, expect, it } from 'vitest';

import type { FrogBot } from '../../../../packages/frogbot/src/frogbot.js';
import { toVM } from '../../../../packages/frogbot/src/vm/records.js';
import { requireAdapter } from '../../../../packages/frogbot/src/vm/run.js';

describe('vm errors', () => {
  it('names the config fix when no adapter is set', () => {
    const frogbot = { config: {} } as Pick<FrogBot, 'config'> as FrogBot;

    expect(() => requireAdapter(frogbot)).toThrow(
      expect.objectContaining({ code: 'vm.unconfigured', status: 500 }),
    );
  });

  it('reports a malformed stored VM as a vm error', () => {
    expect(() => toVM({ id: 'x' })).toThrow(expect.objectContaining({ code: 'vm.malformed' }));
  });
});
