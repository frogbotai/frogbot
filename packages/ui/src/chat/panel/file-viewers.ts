import type { ComponentType } from 'react';

import { kindFrom } from '../attachment-kind.js';

/** A file the side panel shows: its bytes and an object URL for them. */
export type PanelFile = {
  blob: Blob;
  mediaType: string;
  name: string;
  url: string;
};

/** The most a viewer shows before it says what it left out. */
export type FileViewerCaps = {
  bytes?: number;
  columns?: number;
  pages?: number;
  rows?: number;
};

export type FileViewerProps = {
  caps: FileViewerCaps;
  file: PanelFile;
};

/**
 * Shows files of some media types in the side panel. `mime` takes exact types and `type/*`
 * wildcards, in any case. `problem` reads the file's first 4 KB before the viewer loads and
 * returns why it can't show them, if it can't; it may return a promise, and read the whole `file`
 * when the first bytes aren't enough. Load heavy viewers with `React.lazy`, so their
 * code downloads only when a matching file opens.
 */
export type FileViewer = {
  caps?: FileViewerCaps;
  component: ComponentType<FileViewerProps>;
  mime: string | readonly string[];
  problem?: (
    bytes: Uint8Array,
    file: PanelFile,
  ) => string | undefined | Promise<string | undefined>;
};

const EXTENSION_TYPES: Record<string, string> = {
  avif: 'image/avif',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  m4a: 'audio/mp4',
  markdown: 'text/markdown',
  md: 'text/markdown',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  oga: 'audio/ogg',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  png: 'image/png',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  svg: 'image/svg+xml',
  tsv: 'text/tab-separated-values',
  wav: 'audio/wav',
  webm: 'video/webm',
  webp: 'image/webp',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const OFFICE_EXTENSIONS = new Set(['docx', 'pptx', 'xlsx']);

const GENERIC_TYPES = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
  'text/plain',
]);

const OLE_TYPES = new Set(['application/x-cfb', 'application/x-ole-storage']);

const OLE_EXTENSIONS = new Set(['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx']);

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');

  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * The media type the panel picks a viewer by: the stored type, unless it's generic, then the
 * file extension's, then `text/plain` when the first bytes read as text. Text stored for an Office
 * file, such as a Word file's extracted text, stays text. An OLE compound file, which is what an
 * older or password-protected Office file sniffs as, takes its Office type from its extension.
 */
export function fileMediaType({
  head,
  mediaType,
  name,
}: {
  head?: Uint8Array;
  mediaType: string;
  name: string;
}): string {
  const stored = mediaType.split(';', 1)[0].trim().toLowerCase();
  const extension = fileExtension(name);

  if (OLE_TYPES.has(stored)) {
    return OLE_EXTENSIONS.has(extension) ? EXTENSION_TYPES[extension] : 'application/x-cfb';
  }

  if (!GENERIC_TYPES.has(stored)) return stored;

  const byExtension = EXTENSION_TYPES[extension];

  if (byExtension && !(stored === 'text/plain' && OFFICE_EXTENSIONS.has(extension))) {
    return byExtension;
  }

  if (stored === 'text/plain') return stored;

  return kindFrom({ mediaType: stored, filename: name, head }) === 'text'
    ? 'text/plain'
    : stored || 'application/octet-stream';
}

function matches(value: string, mediaType: string): boolean {
  const pattern = value.toLowerCase();

  if (pattern === '*/*' || pattern === mediaType) return true;

  return pattern.endsWith('/*') && mediaType.startsWith(pattern.slice(0, -1));
}

/** The first viewer that takes `mediaType`. */
export function matchFileViewer(
  viewers: readonly FileViewer[],
  mediaType: string,
): FileViewer | undefined {
  return viewers.find(({ mime }) =>
    (typeof mime === 'string' ? [mime] : mime).some((pattern) => matches(pattern, mediaType)),
  );
}
