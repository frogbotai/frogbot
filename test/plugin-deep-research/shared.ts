import { testPort } from '../__helpers/shared/testPorts.js';

export const agentSlug = 'researcher';
export const racerSlug = 'racer';
export const filesSlug = 'files';
export const modelPort = testPort(4001);
export const pagePort = testPort(4002);
export const searched: string[] = [];
export const noFilesName = 'no-files';

/** Runs before each stub search, so a test can act mid-run. */
export const searchHooks: { before?: () => Promise<void> } = {};

/** Runs inside the racer agent's `slow_lookup` call, so a test can act while that step is still open. */
export const sibling: { during?: () => Promise<void> } = {};
