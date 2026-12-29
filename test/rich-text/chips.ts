import { type MentionData, mentionsOf } from '@frogbotai/richtext-lexical';

import type { RichTextArticle } from './frogbot-types.js';
import { articlesSlug } from './shared.js';

export type Chip = MentionData;

export function notes(...chips: Chip[]): RichTextArticle['notes'] {
  const value: unknown = {
    root: {
      children: [
        {
          children: chips.map((chip) => ({ ...chip, type: 'mention', version: 1 })),
          direction: 'ltr',
          format: '',
          indent: 0,
          textFormat: 0,
          type: 'paragraph',
          version: 1,
        },
      ],
      direction: 'ltr',
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  };

  return value as RichTextArticle['notes'];
}

export const content = {
  root: {
    children: [
      {
        children: [
          {
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text: 'Body',
            type: 'text',
            version: 1,
          },
        ],
        direction: 'ltr',
        format: '',
        indent: 0,
        textFormat: 0,
        type: 'paragraph',
        version: 1,
      },
    ],
    direction: 'ltr',
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
} as RichTextArticle['content'];

/** Rich text that holds only a link to another article. */
export function linkTo(id: number | string): RichTextArticle['content'] {
  const value: unknown = {
    root: {
      children: [
        { format: '', relationTo: articlesSlug, type: 'relationship', value: id, version: 2 },
      ],
      direction: 'ltr',
      format: '',
      indent: 0,
      type: 'root',
      version: 1,
    },
  };

  return value as RichTextArticle['content'];
}

export function chips(doc: { notes?: unknown }) {
  return mentionsOf(doc.notes).map(({ chipId, label, value }) => ({ chipId, label, value }));
}
