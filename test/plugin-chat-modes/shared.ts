import { testPort } from '../__helpers/shared/testPorts.js';

export const modelPort = testPort(4003);
export const agentSlug = 'builder';
/** An agent the plugin's `agents` leaves out. */
export const otherAgentSlug = 'other';

/** Each `execute` of the test tools, with the mode it ran in. */
export const toolRuns: Array<{ tool: string; mode?: string }> = [];
