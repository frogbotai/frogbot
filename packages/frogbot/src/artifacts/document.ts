import { z } from 'zod';

import type { ArtifactKind } from './types.js';

export const DOCUMENT_MAX_CHARACTERS = 200_000;

const instructions =
  'A markdown document the person can edit, such as a report, a draft or notes. Write GitHub-flavored markdown only: headings, bold, italic, strikethrough, inline code, links, lists, task lists, blockquotes, code fences, rules, tables and footnotes. Link a record as `[label](record:<collection>/<id>)`. Use `artifact_edit` for small changes and `artifact_write` to rewrite it.';

/**
 * A markdown document, edited in the panel with a GitHub-flavored markdown editor and a Source view,
 * in Editing, Suggesting or Viewing mode.
 */
export const documentArtifact: ArtifactKind<z.ZodString> = {
  slug: 'document',
  label: 'Document',
  icon: 'note',
  component: '@frogbotai/ui/chat/artifacts#DocumentArtifact',
  content: z.string().max(DOCUMENT_MAX_CHARACTERS).describe('GitHub-flavored markdown'),
  defaultContent: () => '',
  instructions,
  modes: [
    {
      slug: 'editing',
      label: 'Editing',
      description: 'Change the document directly',
      icon: 'pencil',
    },
    {
      slug: 'suggesting',
      label: 'Suggesting',
      description: 'Edits become suggestions to accept or reject',
      icon: 'bubble-chat',
      edits: 'suggest',
    },
    {
      slug: 'viewing',
      label: 'Viewing',
      description: "You can't edit. The agent still can.",
      icon: 'eye',
      edits: 'none',
    },
  ],
};
