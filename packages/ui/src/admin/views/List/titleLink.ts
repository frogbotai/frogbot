import type { PayloadRequest, SanitizedCollectionConfig, ViewTypes } from 'payload';
import { formatAdminURL } from 'payload/shared';

import type { TitleLinks } from './rowIds.js';

/**
 * The title column and each record's edit URL, as Payload links the first column: its default
 * URL, or the collection's `formatDocURL`, which leaves the title unlinked when it returns
 * nothing.
 */
export function titleLinks({
  collectionConfig,
  req,
  viewType,
}: {
  collectionConfig: SanitizedCollectionConfig;
  req: PayloadRequest;
  viewType?: ViewTypes;
}): TitleLinks {
  const collectionSlug = collectionConfig.slug;
  const { formatDocURL, useAsTitle } = collectionConfig.admin;
  const trash = viewType === 'trash' ? '/trash' : '';

  return {
    accessor: useAsTitle || 'id',
    href: (doc) => {
      const defaultURL = formatAdminURL({
        adminRoute: req.payload.config.routes.admin,
        path: `/collections/${collectionSlug}${trash}/${encodeURIComponent(String(doc.id))}`,
      });

      if (typeof formatDocURL !== 'function') return defaultURL;

      const url = formatDocURL({ collectionSlug, defaultURL, doc, req, viewType });

      return typeof url === 'string' ? url : undefined;
    },
  };
}
