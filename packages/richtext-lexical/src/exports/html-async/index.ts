import type { HTMLConvertersAsync } from '@payloadcms/richtext-lexical/html-async';

import { mentionHTML } from '../../features/mention/shared.js';

/** HTML converter for `convertLexicalToHTMLAsync()` and `lexicalHTMLField()`: `@Sam`. */
export const MentionHTMLConverter: HTMLConvertersAsync = { mention: mentionHTML };

export * from '@payloadcms/richtext-lexical/html-async';
