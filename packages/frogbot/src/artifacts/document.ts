import { z } from 'zod';

import type { ArtifactKind } from './types.js';

export const DOCUMENT_MAX_CHARACTERS = 200_000;

const instructions =
  'A markdown document the person can edit, such as a report, a draft or notes. Write GitHub-flavored markdown only: headings, bold, italic, strikethrough, inline code, links, lists, task lists, blockquotes, code fences, rules, tables and footnotes. Link a record as `[label](record:<collection>/<id>)`. Use `artifact_edit` for small changes and `artifact_write` to rewrite it.';

/** A markdown document, edited in the panel with a GitHub-flavored markdown editor and a Source view. */
export const documentArtifact: ArtifactKind<z.ZodString> = {
  slug: 'document',
  label: 'Document',
  icon: 'note',
  component: '@frogbotai/ui/chat/artifacts#DocumentArtifact',
  content: z.string().max(DOCUMENT_MAX_CHARACTERS).describe('GitHub-flavored markdown'),
  defaultContent: () => '',
  instructions,
};
