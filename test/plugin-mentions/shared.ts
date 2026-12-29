import { testPort } from '../__helpers/shared/testPorts.js';

/** The stub chat model the test agent talks to. */
export const modelPort = testPort(3979);

/** Deal notes the `note_deal` tool writes, each one mentioning the agent again. */
export const notedDeals: string[] = [];
