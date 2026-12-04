import { lazy } from 'react';

import type { FileViewer } from './file-viewers.js';

const TEXT_TYPES = [
  'text/*',
  'application/json',
  'application/ld+json',
  'application/toml',
  'application/x-toml',
  'application/x-yaml',
  'application/xml',
  'application/yaml',
];

/** The viewers core ships, each loaded only when a file of its type opens. Text is last, as the catch-all for `text/*`. */
export const coreFileViewers: readonly FileViewer[] = [
  { component: lazy(() => import('./viewers/image.js')), mime: 'image/*' },
  {
    caps: { pages: 50 },
    component: lazy(() => import('./viewers/pdf.js')),
    mime: 'application/pdf',
    problem: (bytes) =>
      new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')
        ? undefined
        : "This file isn't a readable PDF.",
  },
  {
    caps: { bytes: 1_000_000 },
    component: lazy(() => import('./viewers/markdown.js')),
    mime: 'text/markdown',
  },
  {
    caps: { bytes: 10_000_000, columns: 200, rows: 1000 },
    component: lazy(() => import('./viewers/csv.js')),
    mime: ['text/csv', 'text/tab-separated-values'],
  },
  { component: lazy(() => import('./viewers/media.js')), mime: ['audio/*', 'video/*'] },
  {
    caps: { bytes: 1_000_000 },
    component: lazy(() => import('./viewers/code.js')),
    mime: TEXT_TYPES,
  },
];
