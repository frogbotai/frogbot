import type { SanitizedConfig } from 'payload';

import { coordinateAuthEndpoints } from '../auth/endpoints.js';
import { markLocalSignOut } from '../auth/localSignIn.js';
import { isSignInCollection } from '../auth/signIn/isSignInCollection.js';
import { validateSignInFields } from '../auth/signIn/validate.js';
import { batchBulkUpdates } from '../collections/bulkUpdate.js';
import { wrapCollectionAccess } from '../collections/config/sanitize.js';
import { withBuiltInCells } from '../fields/config/builtInCells.js';
import { dropHierarchyContentsJoin } from './dropHierarchyContentsJoin.js';
import { hideBuiltInGraphQL } from './hideBuiltInGraphQL.js';
import type { AttachFrogBot } from './wrapRequest.js';

/**
 * FrogBot's changes to the config Payload built: each collection's access, built-in field cells, auth
 * endpoints (with the local sign-out mark) and batched bulk updates, then the hierarchy contents join and built-in GraphQL types FrogBot leaves out.
 */
export function finishBuiltConfig(built: SanitizedConfig, attachFrogBot: AttachFrogBot): void {
  for (const collection of built.collections) {
    if (isSignInCollection(collection)) validateSignInFields(collection);
    wrapCollectionAccess(collection, attachFrogBot);
    withBuiltInCells(collection);
    coordinateAuthEndpoints({ collection, attachFrogBot });
    markLocalSignOut(collection, built);
    batchBulkUpdates(collection);
  }

  dropHierarchyContentsJoin(built);
  hideBuiltInGraphQL(built);
}
