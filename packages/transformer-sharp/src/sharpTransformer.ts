import {
  sharpTransformer as payloadSharpTransformer,
  type SharpTransformerOptions,
} from '@payloadcms/transformer-sharp';
import { isSmallImageRequest } from 'frogbot/internal';

import { type Copy, createCopies } from './copies.js';

const COPIES_BYTES = 16 * 1024 * 1024;

const TOO_SLOW_TO_ENCODE = 'image/gif';

type SharpTransformer = ReturnType<typeof payloadSharpTransformer>;

type HandleRequest = NonNullable<SharpTransformer['handleRequest']>;

type RequestArgs = Parameters<HandleRequest>[0];

function versionTag({ doc, documentID }: RequestArgs): string | undefined {
  const time = Date.parse(String(doc.updatedAt));

  return Number.isNaN(time) ? undefined : `"${encodeURIComponent(documentID)}-${time}"`;
}

async function makeCopy(resize: HandleRequest, args: RequestArgs): Promise<Copy | undefined> {
  if (args.mimeType === TOO_SLOW_TO_ENCODE) return undefined;

  try {
    const { response } = await resize(args);

    return response?.ok
      ? { body: await response.arrayBuffer(), headers: response.headers }
      : undefined;
  } catch {
    return undefined;
  }
}

function serveSmallImage(resize: HandleRequest): HandleRequest {
  const findCopy = createCopies(COPIES_BYTES);

  return async (args) => {
    const { collectionSlug, filename, getOriginalFile, req } = args;
    const tag = versionTag(args);
    const caching = { 'Cache-Control': 'private, no-cache', ...(tag ? { ETag: tag } : {}) };

    if (tag && req.headers.get('if-none-match')?.includes(tag)) {
      return {
        response: new Response(null, { headers: caching, status: 304 }),
        status: 'complete',
      };
    }

    const key = [collectionSlug, filename, req.searchParams.get('width'), tag].join('/');
    const make = () => makeCopy(resize, args);
    const copy = await (tag && req.method !== 'HEAD' ? findCopy(key, make) : make());

    const response = copy
      ? new Response(copy.body, { headers: copy.headers })
      : await getOriginalFile();

    if (!response.ok) return { response, status: 'complete' };

    for (const [name, value] of Object.entries(caching)) response.headers.set(name, value);

    return { response, status: 'continue' };
  };
}

/**
 * Payload's sharp transformer. It also makes the small copies FrogBot draws avatars and Drive
 * tiles from, on request, whether or not `dynamic` is on. A browser keeps its copy and asks each
 * time whether it is still current, so the file's `read` access is checked on every view.
 */
export function sharpTransformer(options: SharpTransformerOptions = {}): SharpTransformer {
  const transformer = payloadSharpTransformer(options);
  const { canTransform, handleRequest } = transformer;

  const resizer = options.dynamic
    ? handleRequest
    : payloadSharpTransformer({ dynamic: { withoutEnlargement: true }, sharp: options.sharp })
        .handleRequest;

  const smallImage = serveSmallImage(resizer!);

  transformer.canTransform = (args) =>
    (args.operation === 'request' &&
      args.purpose === 'request-override' &&
      isSmallImageRequest(args.req.searchParams)) ||
    canTransform!(args);

  transformer.handleRequest = (args) =>
    isSmallImageRequest(args.req.searchParams) ? smallImage(args) : handleRequest!(args);

  return transformer;
}
