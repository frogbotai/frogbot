import { $createCodeNode } from '@lexical/code-core';
import { $createHeadingNode, $createQuoteNode } from '@lexical/rich-text';
import { $setBlocksType } from '@lexical/selection';
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  type LexicalEditor,
} from 'lexical';

/** The block types the toolbar's Text style menu sets, with their labels. */
export const BLOCKS = [
  { block: 'paragraph', label: 'Text' },
  { block: 'h1', label: 'Heading 1' },
  { block: 'h2', label: 'Heading 2' },
  { block: 'h3', label: 'Heading 3' },
  { block: 'quote', label: 'Quote' },
  { block: 'code', label: 'Code block' },
] as const;

/**
 * Turns the selected blocks into `block`. A ranged selection becomes one code block holding its
 * text, as Lexical's playground does, rather than one code block per line.
 */
export function setBlock(editor: LexicalEditor, block: (typeof BLOCKS)[number]['block']) {
  editor.update(() => {
    const selection = $getSelection();

    if (!$isRangeSelection(selection)) return;

    if (block === 'code' && !selection.isCollapsed()) {
      const text = selection.getTextContent().replace(/\n\n/g, '\n');

      selection.insertNodes([$createCodeNode()]);
      $getSelection()?.insertRawText(text);

      return;
    }

    $setBlocksType(selection, () =>
      block === 'paragraph'
        ? $createParagraphNode()
        : block === 'quote'
          ? $createQuoteNode()
          : block === 'code'
            ? $createCodeNode()
            : $createHeadingNode(block),
    );
  });
}
