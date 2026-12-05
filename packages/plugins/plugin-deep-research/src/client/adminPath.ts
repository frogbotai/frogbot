/**
 * A document's edit view under the admin route. An admin mounted at `/` gives
 * `/collections/files/1`, never `//collections/files/1`, which a browser reads as the host
 * `collections`.
 */
export function adminDocumentPath(
  adminRoute: string,
  collection: string,
  id: string | number,
): string {
  const base = adminRoute.replace(/\/+$/, '');

  return `${base}/collections/${encodeURIComponent(collection)}/${encodeURIComponent(String(id))}`;
}
