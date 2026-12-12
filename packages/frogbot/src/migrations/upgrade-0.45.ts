export { rowIDMigration as dynamic } from './rowIDs.js';

/** MongoDB keeps array and block row IDs inside each document, so it has nothing to convert. */
export const imports = '';

export const upSQL = `  // MongoDB keeps array and block row IDs as they are.
`;

export const downSQL = `  // Migration code
`;
