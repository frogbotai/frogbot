import {
  type Mention,
  mentionsOf,
  mentionText,
  type SerializedMentionNode,
} from '@frogbotai/richtext-lexical';
import { convertLexicalToPlaintext } from '@frogbotai/richtext-lexical/plaintext';

/** How long an excerpt may be, in characters. */
export const EXCERPT_LENGTH = 140;

type AnyField = {
  access?: { read?: unknown };
  blockReferences?: (string | { slug: string })[];
  blocks?: { fields: AnyField[]; slug: string }[];
  editor?: unknown;
  fields?: AnyField[];
  localized?: boolean;
  name?: string;
  tabs?: AnyField[];
  type?: string;
};

type Block = { fields: AnyField[]; slug: string };

/** One mention-enabled rich text value in a saved document. */
export type ScannedField = {
  /** Whether the chips' text may be copied into an excerpt: not when the field, or a parent, has its own read access. */
  excerpts: boolean;
  /** Dot path to the rich text field, with array and block indexes, for example `sections.0.body`. */
  fieldPath: string;
  /** `null` unless the field, or a parent, is localized. */
  locale: null | string;
  mentions: (Mention & { excerpt: string })[];
};

type Walk = {
  blocks: Block[];
  excerpts: boolean;
  locale: null | string;
  localized: boolean;
  out: ScannedField[];
  path: string[];
};

function hasMentions(editor: unknown): boolean {
  const map = (editor as { editorConfig?: { resolvedFeatureMap?: unknown } } | undefined)
    ?.editorConfig?.resolvedFeatureMap;

  return map instanceof Map && map.has('mention');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isRichText(value: unknown): boolean {
  return isRecord(value) && isRecord(value.root);
}

function clip(text: string): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());

  return chars.length > EXCERPT_LENGTH
    ? `${chars.slice(0, EXCERPT_LENGTH - 1).join('')}…`
    : chars.join('');
}

/**
 * The plain text of the top-level block holding the chip `own`, such as its paragraph. Only
 * that chip and agent chips show their names; other record chips show `@…`, since the reader of
 * the row may not be able to read those records.
 */
export function excerptAt(value: unknown, own: Mention): string {
  const isOwn = (node: SerializedMentionNode) =>
    own.chipId
      ? node.chipId === own.chipId
      : !node.chipId && node.value === own.value && node.relationTo === own.relationTo;

  if (!isRichText(value)) return '';

  const index = own.path[2];
  const root = (value as { root: { children?: unknown[] } }).root;
  const block = typeof index === 'number' ? root.children?.[index] : undefined;

  if (!block) return '';

  const text = convertLexicalToPlaintext({
    converters: {
      mention: ({ node }: { node: SerializedMentionNode }) =>
        node.kind === 'agent' || isOwn(node) ? mentionText(node) : '@…',
    },
    data: { root: { ...root, children: [block] } } as Parameters<
      typeof convertLexicalToPlaintext
    >[0]['data'],
  });

  return clip(text);
}

function readRichText(field: AnyField, value: unknown, walk: Walk) {
  if (!hasMentions(field.editor) || !isRichText(value)) return;

  walk.out.push({
    excerpts: walk.excerpts,
    fieldPath: walk.path.join('.'),
    locale: walk.localized ? walk.locale : null,
    mentions: mentionsOf(value).map((mention) => ({
      ...mention,
      excerpt: walk.excerpts ? excerptAt(value, mention) : '',
    })),
  });
}

function blockFields(field: AnyField, type: unknown, blocks: Block[]): AnyField[] | undefined {
  const own = field.blocks?.find((block) => block.slug === type);

  if (own) return own.fields;

  const known = field.blockReferences?.some(
    (ref) => (typeof ref === 'string' ? ref : ref.slug) === type,
  );

  return known ? blocks.find((block) => block.slug === type)?.fields : undefined;
}

function walkField(field: AnyField, data: Record<string, unknown>, walk: Walk) {
  const named = typeof field.name === 'string' && field.name !== '';
  const nested: Walk = {
    ...walk,
    excerpts: walk.excerpts && !field.access?.read,
    localized: walk.localized || Boolean(field.localized),
  };

  if (field.type === 'tabs') {
    for (const tab of field.tabs ?? []) walkField({ ...tab, type: 'group' }, data, walk);

    return;
  }

  if (!named) {
    walkFields(field.fields ?? [], data, nested);

    return;
  }

  const name = field.name as string;
  const value = data[name];
  const at = { ...nested, path: [...walk.path, name] };

  if (value === undefined || value === null) return;

  if (field.localized && !walk.localized && walk.locale === 'all' && isRecord(value)) {
    for (const [locale, localValue] of Object.entries(value)) {
      walkField(
        { ...field, localized: false },
        { [name]: localValue },
        {
          ...walk,
          excerpts: nested.excerpts,
          locale,
          localized: true,
        },
      );
    }

    return;
  }

  if (field.type === 'richText') {
    readRichText(field, value, at);

    return;
  }

  if (field.type === 'group' && isRecord(value)) {
    walkFields(field.fields ?? [], value, at);

    return;
  }

  if (!Array.isArray(value)) return;

  value.forEach((row, index) => {
    if (!isRecord(row)) return;

    const fields =
      field.type === 'blocks' ? blockFields(field, row.blockType, walk.blocks) : field.fields;

    if (fields && (field.type === 'array' || field.type === 'blocks')) {
      walkFields(fields, row, { ...at, path: [...at.path, String(index)] });
    }
  });
}

function walkFields(fields: readonly AnyField[], data: Record<string, unknown>, walk: Walk) {
  for (const field of fields) walkField(field, data, walk);
}

/**
 * Every mention-enabled rich text value among `fields` in `data`, with its chips. Only keys
 * present in `data` are read, so a partial save scans only what it saved. `locale` is the save's
 * locale; `'all'` reads every locale of a localized field.
 */
export function scanDocument(args: {
  blocks?: readonly unknown[];
  data: Record<string, unknown>;
  fields: readonly unknown[];
  locale: null | string;
}): ScannedField[] {
  const out: ScannedField[] = [];

  walkFields(args.fields as AnyField[], args.data, {
    blocks: (args.blocks ?? []) as Block[],
    excerpts: true,
    locale: args.locale,
    localized: false,
    out,
    path: [],
  });

  return out;
}

/** Whether `fields` has a rich text field anywhere, at config time, before editors are sanitized. */
export function hasRichText(fields: readonly unknown[]): boolean {
  return (fields as AnyField[]).some((field) => {
    if (field.type === 'richText') return true;
    if (field.type === 'tabs') {
      return (field.tabs ?? []).some((tab) => hasRichText(tab.fields ?? []));
    }

    if (field.type === 'blocks') return true;

    return Array.isArray(field.fields) && hasRichText(field.fields);
  });
}
