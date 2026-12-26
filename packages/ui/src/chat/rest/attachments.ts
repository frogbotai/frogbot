import type { FrogBotSDK } from '@frogbotai/sdk';

import type { ChatId, ChatPlatformAdapter } from '../adapter.js';
import { kindFrom } from '../attachment-kind.js';
import { withTileReader } from '../attachment-tile.js';

type StoredAsset = {
  filename: string;
  mimeType: string;
  filesize?: number | null;
  text?: string | null;
  updatedAt?: string;
};

function isSameOrigin(url: string): boolean {
  return new URL(url, window.location.href).origin === window.location.origin;
}

function imageLoads(url: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();

    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;

    signal.addEventListener('abort', () => {
      image.src = '';
      resolve(false);
    });
  });
}

/** Reads chat assets over REST: whole for `readAttachment`, and without unneeded bytes for a tile. */
export function createReadAttachment({
  assetsSlug,
  linkable,
  sdk,
}: {
  assetsSlug: () => Promise<string>;
  /** A plain link may reach the server's files; false when requests carry headers a link can't. */
  linkable: boolean;
  sdk: FrogBotSDK;
}): NonNullable<ChatPlatformAdapter['readAttachment']> {
  const readAsset = async (id: ChatId, signal: AbortSignal) => {
    const collectionPath = `/${encodeURIComponent(await assetsSlug())}`;
    const response = await sdk.request(
      `${collectionPath}/${encodeURIComponent(String(id))}?depth=0`,
      { signal },
    );

    const asset = (await response.json()) as StoredAsset;

    signal.throwIfAborted();

    if (!asset.filename || !asset.mimeType) throw new Error('Attachment unavailable');

    const stored = { filename: asset.filename, mediaType: asset.mimeType };

    return {
      asset,
      path: `${collectionPath}/file/${encodeURIComponent(asset.filename)}`,
      stored,
      sized: { ...stored, ...(asset.filesize == null ? {} : { filesize: asset.filesize }) },
    };
  };

  const readBytes = async (path: string, signal: AbortSignal) =>
    (await sdk.request(path, { signal })).blob();

  const fileURL = (path: string, { updatedAt }: StoredAsset) => {
    const url = `${sdk.baseURL}${path}`;

    if (!linkable || !isSameOrigin(url)) return undefined;

    return updatedAt ? `${url}?${encodeURIComponent(updatedAt)}` : url;
  };

  return withTileReader(
    async (id, { as, signal }) => {
      const { asset, path, stored, sized } = await readAsset(id, signal);

      if (typeof asset.text === 'string' && as !== 'blob') return { ...stored, text: asset.text };

      return { ...sized, blob: await readBytes(path, signal) };
    },
    async (id, { opens, signal }) => {
      const { asset, path, stored, sized } = await readAsset(id, signal);

      if (typeof asset.text === 'string') return { ...stored, text: asset.text };

      const url = fileURL(path, asset);

      if (stored.mediaType.startsWith('image/')) {
        if (kindFrom(stored) === 'image' && url && (await imageLoads(url, signal))) {
          return { ...sized, url };
        }

        signal.throwIfAborted();
      } else if (kindFrom(stored) === 'pdf' && (opens || url)) {
        return { ...sized, url: url ?? '' };
      }

      return { ...sized, blob: await readBytes(path, signal) };
    },
  );
}
