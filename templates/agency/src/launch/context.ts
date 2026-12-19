import type { FrogBotRequest } from 'frogbot';

import { SAMPLE_RECORDS } from '../hooks/rules';

/** Whether this write is part of loading the sample records, which send no mail and make no links. */
export const fromSamples = (
  req: FrogBotRequest,
  context: Record<string, unknown> | undefined,
) => Boolean(context?.[SAMPLE_RECORDS] || req.context?.[SAMPLE_RECORDS]);
