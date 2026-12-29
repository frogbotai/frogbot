import { describe, expect, it } from 'vitest';

import * as ui from '../../../packages/ui/src/index.js';

describe('@frogbotai/ui view exports', () => {
  it('keeps layout constants and internal helpers private', () => {
    for (const name of ['TIMELINE_DAY_WIDTH', 'TIMELINE_MODES', 'getDayAt', 'stepTimelineDate']) {
      expect(ui).not.toHaveProperty(name);
    }
  });
});
