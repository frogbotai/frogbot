import { formatAdminURL } from 'payload/shared';

import { toPayloadRequest } from '../seams/request.js';
import type { FrogBotRequest } from '../types/request.js';

const SMALL_IMAGES = {
  avatar: { width: '128', height: '128' },
  tile: { width: '640', height: '360' },
};

export type SmallImageURLProps = {
  req: FrogBotRequest;
  size: keyof typeof SMALL_IMAGES;
  slug: string;
  url: string;
};

/**
 * Asks the file endpoint for a small copy of an image, cut to the shape it is drawn in at twice its
 * size there. A file served from anywhere else, or by an app without an image transformer, keeps
 * its URL.
 */
export function smallImageURL({ req, size, slug, url }: SmallImageURLProps): string {
  const { routes, serverURL, upload } = toPayloadRequest(req).payload.config;
  const endpoint = formatAdminURL({ apiRoute: routes.api, path: `/${slug}/file`, serverURL });

  if (!upload.transformers.length || !url.startsWith(endpoint)) return url;

  return `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams(SMALL_IMAGES[size]).toString()}`;
}

/** Whether a file request asks for one of the sizes `smallImageURL` gives. */
export function isSmallImageRequest(searchParams: undefined | URLSearchParams): boolean {
  return Object.values(SMALL_IMAGES).some(
    ({ width, height }) =>
      searchParams?.get('width') === width && searchParams.get('height') === height,
  );
}
