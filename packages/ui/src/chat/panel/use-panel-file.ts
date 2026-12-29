'use client';

import { useEffect, useRef, useState } from 'react';

import { fileMediaType, type PanelFile } from './file-viewers.js';

const HEAD_BYTES = 4096;

/**
 * Loads the file the side panel shows for `key`, and again when `key` changes: its bytes from
 * `load`, the media type its first 4 KB show, and an object URL that lasts until the next file.
 * `undefined` while it loads.
 */
export function usePanelFile(
  key: string | undefined,
  load: (signal: AbortSignal) => Promise<{ blob: Blob; mediaType?: string; name: string }>,
): { file?: PanelFile; failed?: true } | undefined {
  const latestLoad = useRef(load);
  const [state, setState] = useState<{ key: string; file?: PanelFile; failed?: true }>();

  useEffect(() => {
    latestLoad.current = load;
  });

  useEffect(() => {
    if (key === undefined) return;

    const controller = new AbortController();
    let url: string | undefined;

    latestLoad
      .current(controller.signal)
      .then(async ({ blob, mediaType, name }) => {
        const head = new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer());

        if (controller.signal.aborted) return;

        url = URL.createObjectURL(blob);

        setState({
          key,
          file: {
            blob,
            mediaType: fileMediaType({ head, mediaType: mediaType || blob.type, name }),
            name,
            url,
          },
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ key, failed: true });
      });

    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);

  return state && state.key === key ? state : undefined;
}
