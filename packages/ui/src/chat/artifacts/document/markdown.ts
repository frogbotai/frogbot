import { CodeNode } from '@lexical/code-core';
import {
  $createHorizontalRuleNode,
  $isHorizontalRuleNode,
  HorizontalRuleNode,
} from '@lexical/extension';
import { LinkNode } from '@lexical/link';
import { ListItemNode, ListNode } from '@lexical/list';
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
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
import type { Klass, LexicalNode, LexicalNodeReplacement } from 'lexical';

import {
  FOOTNOTE_DEFINITION,
  FOOTNOTE_REFERENCE,
  FootnoteDefinitionNode,
  FootnoteReferenceNode,
} from './footnotes.js';
import { linkReplacement, RecordLinkNode } from './record-links.js';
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

const TABLE = tableTransformer(() => documentTransformers);

/** What fires while a person types. */
export const documentShortcutTransformers: Transformer[] = [
  FOOTNOTE_REFERENCE,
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
];

/**
 * GitHub-flavored markdown, limited to what reads back unchanged, plus footnotes. The first two
 * would fire on a half-typed row or note, so typing leaves them out. Among transformers of one
 * kind, the earlier wins.
 */
export const documentTransformers: Transformer[] = [
  FOOTNOTE_DEFINITION,
  TABLE,
  ...documentShortcutTransformers,
];

export const documentNodes: (Klass<LexicalNode> | LexicalNodeReplacement)[] = [
  FootnoteReferenceNode,
  FootnoteDefinitionNode,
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
  RecordLinkNode,
  linkReplacement,
];

/** Replaces the editor's content with `markdown`. Call inside `editor.update`. */
export function $importDocument(markdown: string): void {
  $convertFromMarkdownString(markdown, documentTransformers);
}

/** The editor's content as markdown. Call inside `editor.read` or `editor.update`. */
export function $exportDocument(): string {
  return $convertToMarkdownString(documentTransformers);
}
