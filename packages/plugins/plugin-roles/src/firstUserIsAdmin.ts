import type { CollectionBeforeChangeHook } from 'frogbot';

/**
 * Makes the first user an admin, so the person who sets up the app can manage it. List it in the
 * users collection's `hooks.beforeChange`.
 */
export const firstUserIsAdmin: CollectionBeforeChangeHook = async ({
  collection,
  data,
  operation,
  req,
}) => {
  if (operation !== 'create') return data;

  const { docs } = await req.frogbot.find({
    collection: collection.slug,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req,
  });

  return docs.length === 0 ? { ...data, roles: ['admin'] } : data;
};
