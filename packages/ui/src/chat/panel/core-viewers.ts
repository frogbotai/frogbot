import { lazy } from 'react';

import type { FileViewer } from './file-viewers.js';
import { legacyProblem, zipProblem } from './viewers/zip-problem.js';

const MIB = 1024 * 1024;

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

/**
 * The viewers core ships, each loaded only when a file of its type opens. Text is last, as the
 * catch-all for `text/*`. A PDF past `bytes` isn't loaded at all; text past `bytes` shows its first
 * `bytes`. CSV `rows` counts data rows, under the header row. Office files past `bytes` aren't
 * read; a sheet shows its first `rows` rows and `columns` columns, and a deck its first `pages`
 * slides. Older `.doc`, `.xls` and `.ppt` files get a notice and Download.
 */
export const coreFileViewers: readonly FileViewer[] = [
  { component: lazy(() => import('./viewers/image.js')), mime: 'image/*' },
  {
    caps: { bytes: 40 * MIB },
    component: lazy(() => import('./viewers/pdf.js')),
    mime: 'application/pdf',
    problem: (bytes) =>
      new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')
        ? undefined
        : "This file isn't a readable PDF.",
  },
  {
    caps: { bytes: 2 * MIB },
    component: lazy(() => import('./viewers/markdown.js')),
    mime: 'text/markdown',
  },
  {
    caps: { bytes: 25 * MIB, columns: 200, rows: 10_000 },
    component: lazy(() => import('./viewers/csv.js')),
    mime: ['text/csv', 'text/tab-separated-values'],
  },
  { component: lazy(() => import('./viewers/media.js')), mime: ['audio/*', 'video/*'] },
  {
    caps: { bytes: 25 * MIB },
    component: lazy(() => import('./viewers/word.js')),
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    problem: zipProblem('Word'),
  },
  {
    caps: { bytes: 25 * MIB, columns: 200, rows: 10_000 },
    component: lazy(() => import('./viewers/excel.js')),
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    problem: zipProblem('Excel'),
  },
  {
    caps: { bytes: 50 * MIB, pages: 100 },
    component: lazy(() => import('./viewers/powerpoint.js')),
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    problem: zipProblem('PowerPoint'),
  },
  {
    component: lazy(() => import('./viewers/legacy-office.js')),
    mime: [
      'application/msword',
      'application/vnd.ms-excel',
      'application/vnd.ms-office',
      'application/vnd.ms-powerpoint',
      'application/x-cfb',
    ],
    problem: legacyProblem,
  },
  {
    caps: { bytes: 2 * MIB },
    component: lazy(() => import('./viewers/code.js')),
    mime: TEXT_TYPES,
  },
];
