'use client';

import { useEffect, useState } from 'react';

import type { FileViewerProps } from '../file-viewers.js';
import { formatCount, ViewerNotice } from './notice.js';
import { sanitizeOfficeHtml } from './office-html.js';
import { officeError, readZip } from './office-zip.js';

async function convert(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();

  readZip(new Uint8Array(arrayBuffer), () => false);

  const { default: mammoth } = await import('mammoth');
  const input = { arrayBuffer, buffer: arrayBuffer };
  const result = await mammoth.convertToHtml(input, { includeEmbeddedStyleMap: false });

  return sanitizeOfficeHtml(result.value);
}

export default function WordViewer({ caps, file }: FileViewerProps) {
  const [state, setState] = useState<{ blob: Blob; html?: string; error?: string }>();
  const limit = caps.bytes ?? Infinity;
  const tooLarge = file.blob.size > limit;

  useEffect(() => {
    if (tooLarge) return;

    let active = true;
    const { blob } = file;

    convert(blob).then(
      (html) => active && setState({ blob, html }),
      (error: unknown) => active && setState({ blob, error: officeError(error, 'Word') }),
    );

    return () => {
      active = false;
    };
  }, [file, tooLarge]);

  if (tooLarge) {
    return (
      <ViewerNotice>
        This file is over {formatCount(limit)} bytes, too large to preview. Download it to open it.
      </ViewerNotice>
    );
  }

  const current = state?.blob === file.blob ? state : undefined;

  if (current?.error) return <ViewerNotice>{current.error}</ViewerNotice>;

  if (current?.html === undefined) return null;

  if (current.html.trim() === '') return <ViewerNotice>This document is empty.</ViewerNotice>;

  return (
    <div
      className="fb-file-view__document fb-file-view__word"
      dangerouslySetInnerHTML={{ __html: current.html }}
    />
  );
}
