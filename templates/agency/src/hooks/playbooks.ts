import type { FieldHook } from 'frogbot';

type LexicalNode = { children?: LexicalNode[]; text?: unknown; type?: unknown };

const blocks = new Set(['heading', 'listitem', 'paragraph', 'quote']);

function collect(node: LexicalNode | undefined, out: string[]) {
  if (!node) return;

  if (typeof node.text === 'string') out.push(node.text);

  for (const child of node.children ?? []) collect(child, out);

  if (typeof node.type === 'string' && blocks.has(node.type)) out.push('\n');
}

/** A rich text value as plain text, one line per paragraph, heading or list item. */
export function plainText(value: unknown): string {
  const root = (value as { root?: LexicalNode } | null | undefined)?.root;
  const out: string[] = [];

  collect(root, out);

  return out
    .join('')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Keeps `bodyText` as the playbook body's plain text, so the lexical search index, and with it
 * Cmd+K and the assistant's search, can read what a playbook says.
 */
export const bodyText: FieldHook = ({ originalDoc, siblingData }) =>
  plainText(
    siblingData.body === undefined ? originalDoc?.body : siblingData.body,
  );
