import { testPort } from '../__helpers/shared/testPorts.js';

export const modelPort = testPort(4003);
export const agentSlug = 'builder';

/** Each `execute` of the test tools, with the mode it ran in. */
export const toolRuns: Array<{ tool: string; mode?: string }> = [];
