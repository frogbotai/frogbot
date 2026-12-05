import { CodeNode } from '@lexical/code-core';
import {
  $createHorizontalRuleNode,
  $isHorizontalRuleNode,
  HorizontalRuleNode,
} from '@lexical/extension';
import { LinkNode } from '@lexical/link';
import { ListItemNode, ListNode } from '@lexical/list';
import {
  BOLD_STAR,
  CHECK_LIST,
  CODE,
  type ElementTransformer,
  HEADING,
  INLINE_CODE,
  ITALIC_STAR,
  LINK,
  ORDERED_LIST,
  QUOTE,
  STRIKETHROUGH,
  type Transformer,
  UNORDERED_LIST,
} from '@lexical/markdown';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { TableCellNode, TableNode, TableRowNode } from '@lexical/table';

import type { DocumentFeature } from './features.js';
import { tableTransformer } from './table.js';

const RULE: ElementTransformer = {
  dependencies: [HorizontalRuleNode],
  type: 'element',
  regExp: /^(?:---|\*\*\*|___)\s?$/,
  export: (node) => ($isHorizontalRuleNode(node) ? '---' : null),
  replace: (parent, _children, _match, isImport) => {
    const rule = $createHorizontalRuleNode();

    if (isImport || parent.getNextSibling() !== null) parent.replace(rule);
    else parent.insertBefore(rule);

    rule.selectNext();
  },
};

/**
 * GitHub-flavored markdown's blocks and marks, limited to what reads back unchanged: headings,
 * quotes, lists and task lists, code fences, rules, tables, bold, italic, strikethrough, inline
 * code and links. `cellTransformers` are the transformers table cells use, so later features work
 * inside cells too.
 */
export function gfmFeature(cellTransformers: () => readonly Transformer[]): DocumentFeature {
  const table = tableTransformer(cellTransformers);

  return {
    key: 'gfm',
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      LinkNode,
      HorizontalRuleNode,
      TableNode,
      TableRowNode,
      TableCellNode,
    ],
    transformers: [
      table,
      HEADING,
      QUOTE,
      CHECK_LIST,
      UNORDERED_LIST,
      ORDERED_LIST,
      RULE,
      CODE,
      INLINE_CODE,
      BOLD_STAR,
      ITALIC_STAR,
      STRIKETHROUGH,
      LINK,
    ],
    notTyped: [table],
  };
}
