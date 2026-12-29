import { describe, expect, it } from 'vitest';

import { assertRichTextEditor } from '../../../../packages/frogbot/src/fields/config/assertRichTextEditor.js';

describe('assertRichTextEditor', () => {
  it('reports the collection and the path through a named tab when no editor is configured', () => {
    const config = {
      collections: [
        {
          slug: 'posts',
          fields: [
            {
              type: 'tabs',
              tabs: [{ name: 'layout', fields: [{ name: 'content', type: 'richText' }] }],
            },
          ],
        },
      ],
    };

    expect(() => assertRichTextEditor(config as never)).toThrow(
      "[frogbot] Rich text field 'layout.content' in collection 'posts' requires a Lexical editor",
    );
  });

  it('accepts any rich text field when the config has an editor', () => {
    const config = {
      collections: [{ slug: 'posts', fields: [{ name: 'content', type: 'richText' }] }],
      editor: () => {},
    };

    expect(() => assertRichTextEditor(config as never)).not.toThrow();
  });

  it('accepts a field-level editor in nested blocks', () => {
    const config = {
      collections: [
        {
          slug: 'posts',
          fields: [
            {
              name: 'sections',
              type: 'blocks',
              blocks: [
                { slug: 'copy', fields: [{ name: 'content', type: 'richText', editor: () => {} }] },
              ],
            },
          ],
        },
      ],
    };

    expect(() => assertRichTextEditor(config as never)).not.toThrow();
  });

  it('validates rich text nested in object block references', () => {
    const config = {
      collections: [
        {
          slug: 'posts',
          fields: [
            {
              name: 'layout',
              type: 'blocks',
              blocks: [{ slug: 'copy', fields: [{ name: 'content', type: 'richText' }] }],
            },
          ],
        },
      ],
    };

    expect(() => assertRichTextEditor(config as never)).toThrow(
      "Rich text field 'layout.content' in collection 'posts'",
    );
  });

  it('validates dashboard widget fields', () => {
    const config = {
      admin: {
        dashboard: {
          widgets: [
            {
              Component: './Widget#Widget',
              fields: [{ name: 'content', type: 'richText' }],
              slug: 'welcome',
            },
          ],
        },
      },
      collections: [{ slug: 'posts', fields: [] }],
    };

    expect(() => assertRichTextEditor(config as never)).toThrow(
      "Rich text field 'content' in admin dashboard widget 'welcome'",
    );
  });
});
