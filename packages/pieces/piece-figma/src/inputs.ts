import { z } from 'zod';

import { MAX_NODES } from './nodes.js';

/** What every Figma read costs, for the action descriptions. */
export const COST =
  'Figma counts this against a tight limit: View and Collab seats get about 20 Tier-1 calls a month, and reading one frame takes about 3.';

export const link = z
  .string()
  .min(1)
  .describe(
    'A Figma link copied from the app, such as https://www.figma.com/design/<file key>/<name>?node-id=1-2, or a bare file key.',
  );

export const nodeId = z
  .string()
  .min(1)
  .describe('A node id, such as 1:2. The 1-2 form from a link works too.');

export const nodeIds = z
  .array(nodeId)
  .min(1)
  .max(MAX_NODES)
  .describe(`Node ids, such as 1:2, up to ${MAX_NODES}.`);

export const version = z
  .string()
  .min(1)
  .optional()
  .describe(
    "A file version id, to read the design as it was. Defaults to the file's current version.",
  );
