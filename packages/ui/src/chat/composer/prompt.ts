import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getEditor,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  type LexicalNode,
} from 'lexical';

import type { ComposerAttachment } from '../attachments.js';
import { $isPartialText } from './dictation-node.js';
import { $createMentionNode, $isMentionNode, MentionNode } from './mention-node.js';

/** A mention chip in a prompt; `start` and `end` are the offsets of its `@label` in `text`. */
export interface ComposerMention {
  source: string;
  id: string;
  label: string;
  start: number;
  end: number;
  data?: Record<string, unknown>;
}

/** What the composer holds: plain text, and the mention chips inside it. */
export interface ComposerPrompt {
  text: string;
  mentions: readonly ComposerMention[];
}

export const emptyPrompt: ComposerPrompt = { text: '', mentions: [] };

/** Whether there is anything to send: words, or an attachment. */
export function hasContent(prompt: ComposerPrompt, attachments: readonly ComposerAttachment[]) {
  return Boolean(prompt.text.trim()) || attachments.length > 0;
}

function isMention(value: unknown): value is ComposerMention {
  const mention = value as Partial<ComposerMention> | null;

  return (
    typeof mention === 'object' &&
    mention !== null &&
    typeof mention.label === 'string' &&
    typeof mention.start === 'number' &&
    typeof mention.end === 'number'
  );
}

function $promptNodes() {
  const nodes: { node: LexicalNode; start: number }[] = [];
  let text = '';

  $getRoot()
    .getChildren()
    .forEach((block, index) => {
      if (index > 0) text += '\n';

      for (const node of $isElementNode(block) ? block.getChildren() : [block]) {
        if ($isPartialText(node)) continue;

        nodes.push({ node, start: text.length });
        text += node.getTextContent();
      }
    });

  return { nodes, text };
}

/** Reads the editor's prompt, without a dictation's unsettled words. Call inside `editor.read` or `editor.update`. */
export function $readPrompt(): ComposerPrompt {
  const { nodes, text } = $promptNodes();

  const mentions = nodes.flatMap(({ node, start }) =>
    $isMentionNode(node)
      ? [{ ...node.getMention(), start, end: start + node.getTextContent().length }]
      : [],
  );

  return { text, mentions };
}

/** Replaces the editor's content with a prompt, and puts the caret at its end unless `select` is false. */
export function $writePrompt(prompt: ComposerPrompt, select = true) {
  const root = $getRoot();
  const paragraph = $createParagraphNode();
  const chips = $getEditor().hasNodes([MentionNode]);
  let offset = 0;

  const appendText = (text: string) =>
    text.split('\n').forEach((line, index) => {
      if (index > 0) paragraph.append($createLineBreakNode());
      if (line) paragraph.append($createTextNode(line));
    });

  const mentions = prompt.mentions.filter(isMention).sort((a, b) => a.start - b.start);

  for (const { start, end, ...mention } of mentions) {
    const valid = chips && start >= offset && prompt.text.slice(start, end) === `@${mention.label}`;

    if (!valid) continue;

    appendText(prompt.text.slice(offset, start));
    paragraph.append($createMentionNode(mention));
    offset = end;
  }

  appendText(prompt.text.slice(offset));
  root.clear();
  root.append(paragraph);

  if (select) paragraph.selectEnd();
}

/** The caret's offset in the prompt text, or `undefined` without a collapsed selection. */
export function $caretOffset(): number | undefined {
  const selection = $getSelection();

  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return undefined;

  const { anchor } = selection;
  const { nodes, text } = $promptNodes();

  for (const { node, start } of nodes) {
    if (anchor.type === 'text' && anchor.key === node.getKey()) return start + anchor.offset;

    if (
      anchor.type === 'element' &&
      anchor.key === node.getParent()?.getKey() &&
      anchor.offset === node.getIndexWithinParent()
    ) {
      return start;
    }
  }

  return text.length;
}

/** The message parts a prompt and its attachments send: attachments, the text, then one `data-mention` part per chip. */
export function composerParts(prompt: ComposerPrompt, attachments: readonly ComposerAttachment[]) {
  return [
    ...attachments.map((attachment) =>
      'type' in attachment && attachment.type === 'paste'
        ? {
            type: 'data-paste' as const,
            data: { text: attachment.text, filename: attachment.filename },
          }
        : { type: 'file-reference' as const, ...attachment },
    ),
    ...(prompt.text ? [{ type: 'text' as const, text: prompt.text }] : []),
    ...prompt.mentions.map((mention) => ({ type: 'data-mention' as const, data: mention })),
  ];
}
