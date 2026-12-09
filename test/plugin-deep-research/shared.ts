import { testPort } from '../__helpers/shared/testPorts.js';

export const agentSlug = 'researcher';
export const filesSlug = 'files';
export const modelPort = testPort(4001);
export const pagePort = testPort(4002);
export const searched: string[] = [];
export const noFilesName = 'no-files';

/** Runs before each stub search, so a test can act mid-run. */
export const searchHooks: { before?: () => Promise<void> } = {};
