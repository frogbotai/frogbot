import type { FrogBotConfig } from '../../config/types.js';
import { traverseFields } from '../traverseFields.js';
import type { Field } from './types.js';

function assertFields(fields: Field[], owner: string): void {
  traverseFields({
    fields,
    callback: ({ field, parentPath }) => {
      if (field.type === 'richText' && !field.editor) {
        throw new Error(
          `[frogbot] Rich text field '${parentPath}${field.name}' in ${owner} requires a Lexical editor. Install @frogbotai/richtext-lexical and configure editor: lexicalEditor({}) at the config root or on this field.`,
        );
      }
    },
  });
}

export function assertRichTextEditor({
  admin,
  collections,
  editor,
}: Pick<FrogBotConfig, 'admin' | 'collections' | 'editor'>): void {
  if (editor) return;

  for (const { fields, slug } of collections) assertFields(fields, `collection '${slug}'`);

  for (const { fields = [], slug } of admin?.dashboard?.widgets ?? []) {
    assertFields(fields, `admin dashboard widget '${slug}'`);
  }
}
