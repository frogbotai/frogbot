import type { Page } from '@playwright/test';

/**
 * Deletes the signed-in user's saved setup, grouping and collapsed groups for a collection view, so a filter or a
 * `groupBy` a test opened by URL isn't restored for the specs that follow on the same server. An open view saves its
 * setup again when one of its records changes, so go to `about:blank` before deleting the test's records.
 */
export async function forgetViewSetup(page: Page, collectionSlug: string, viewSlug = 'list') {
  const key = `collection-${collectionSlug}-view-${viewSlug}`;

  await page.request.delete(`/api/payload-preferences/collection-${collectionSlug}`);
  await page.request.delete(`/api/payload-preferences/${key}`);
  await page.request.delete(`/api/payload-preferences/${key}:groups`);
}
