import type { HTMLConverters } from '@payloadcms/richtext-lexical/html';
import type { SerializedLexicalNode } from '@payloadcms/richtext-lexical/lexical';
import type { PlaintextConverters } from '@payloadcms/richtext-lexical/plaintext';

/**
 * What a mention chip stores. A record chip names a collection and a document id; an agent chip
 * has `kind: 'agent'` and the agent's slug as `value`. `chipId` tells two chips for the same
 * target apart and stays with the chip through copy, paste and undo.
 */
export type MentionData = {
  chipId?: string;
  kind?: 'agent';
  /** The name when inserted. Empty when the reader can't read the record, shown as "No access". */
  label: string;
  relationTo?: string;
  value: number | string;
};

/** A mention in saved rich text, for example `{ type: 'mention', relationTo: 'users', value: 7, label: 'Sam', chipId: '…' }`. */
export type SerializedMentionNode = MentionData & SerializedLexicalNode & { type: 'mention' };

/** One collection the `@` menu searches. */
export type MentionCollection = {
  /** Auth collections are also searched, and shown, by email. */
  auth: boolean;
  /** The collection's `avatarField()` and `avatarURL`, read with each row; empty without one. */
  avatarFields: string[];
  /** The group heading in the menu, from the collection's plural label. */
  label: string;
  slug: string;
  /** The field the menu searches and shows: `admin.useAsTitle`, else `email` for auth collections, else `id`. */
  titleField: string;
};

/** What the client feature receives: the REST API's base URL, the collections to search, and the agents it may list. */
export type MentionFeatureClientProps = {
  agents: string[];
  api: string;
  /** For rows with no photo in the @ menu: Gravatar, or initials for `'default'` and custom avatar components. */
  avatar: 'default' | 'gravatar';
  collections: MentionCollection[];
};

/** One chip in a rich text value, as `mentionsOf()` returns it. */
export type Mention = {
  chipId?: string;
  kind: 'agent' | 'record';
  label: string;
  /** Keys from the value to the chip, for example `['root', 'children', 0, 'children', 1]`. */
  path: (number | string)[];
  /** The collection, for a record chip. */
  relationTo?: string;
  value: number | string;
};

/** The text a chip shows for a record the reader can't read. */
export const NO_ACCESS = 'No access';

/** A record's display name: the title field, then email, then `#id`. */
export function personName(
  person: Record<string, unknown> & { id: number | string },
  titleField?: string,
): string {
  for (const value of [titleField ? person[titleField] : undefined, person.email]) {
    if (typeof value === 'string' && value.trim()) return value;
  }

  return `#${person.id}`;
}

/** One or two initials for a mention chip: `Sam Lee` → `SL`, `ro@example.com` → `R`. */
export function mentionInitials(label: string): string {
  const words = label
    .trim()
    .split(/[\s@]+/)
    .filter(Boolean);

  if (label.includes('@') && !label.includes(' ')) return (label.trim()[0] ?? '?').toUpperCase();

  return (
    words
      .slice(0, 2)
      .map((word) => word[0].toUpperCase())
      .join('') || '?'
  );
}

/** The name a chip shows: its label, or "No access" when the reader can't read the record. */
export function mentionLabel(node: Pick<MentionData, 'kind' | 'label' | 'value'>): string {
  if (node.label) return node.label;

  return node.kind === 'agent' ? String(node.value) : NO_ACCESS;
}

/** The text a mention renders as, `@Sam`. */
export function mentionText(node: Pick<MentionData, 'kind' | 'label' | 'value'>): string {
  return `@${mentionLabel(node)}`;
}

/** A random UUID. `crypto.randomUUID` exists only on secure origins, so plain-HTTP admins build one. */
export function newChipId(): string {
  const { crypto } = globalThis;

  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isValue(value: unknown): value is number | string {
  return typeof value === 'number' || typeof value === 'string';
}

function isRichText(value: unknown): value is { root: unknown } {
  if (!value || typeof value !== 'object' || !('root' in value)) return false;

  const root = value.root as { children?: unknown; type?: unknown } | null;

  return Boolean(root && (root.type === 'root' || Array.isArray(root.children)));
}

/**
 * Every chip in a rich text value, in document order, including chips in the rich text of blocks
 * and inline blocks. Two chips for the same target are two entries.
 */
export function mentionsOf(value: unknown): Mention[] {
  const found: Mention[] = [];

  const visitFields = (fields: unknown, path: (number | string)[]) => {
    if (!fields || typeof fields !== 'object') return;

    if (isRichText(fields)) {
      visitNode(fields.root, [...path, 'root']);

      return;
    }

    if ('createdAt' in fields) return;

    if (Array.isArray(fields)) {
      fields.forEach((child, index) => visitFields(child, [...path, index]));

      return;
    }

    for (const [key, child] of Object.entries(fields)) visitFields(child, [...path, key]);
  };

  const visitNode = (node: unknown, path: (number | string)[]) => {
    if (!node || typeof node !== 'object') return;

    const { children, fields, type, ...data } = node as Record<string, unknown>;

    if (type === 'mention') {
      if (!isValue(data.value)) return;

      found.push({
        ...(typeof data.chipId === 'string' && data.chipId ? { chipId: data.chipId } : {}),
        kind: data.kind === 'agent' ? 'agent' : 'record',
        label: typeof data.label === 'string' ? data.label : '',
        path,
        ...(data.kind !== 'agent' && typeof data.relationTo === 'string'
          ? { relationTo: data.relationTo }
          : {}),
        value: data.value,
      });

      return;
    }

    if (Array.isArray(children)) {
      children.forEach((child, index) => visitNode(child, [...path, 'children', index]));
    }

    if (type === 'block' || type === 'inlineBlock') visitFields(fields, [...path, 'fields']);
  };

  if (isRichText(value)) visitNode(value.root, ['root']);

  return found;
}

/**
 * The ids of every record a rich text value mentions, once each, in order. Agent chips are left
 * out; pass `relationTo` to keep one collection's, for example the users a comment mentions.
 */
export function mentionedIds(value: unknown, relationTo?: string): (number | string)[] {
  const ids = new Map<string, number | string>();

  for (const mention of mentionsOf(value)) {
    if (mention.kind !== 'record') continue;
    if (relationTo && mention.relationTo && mention.relationTo !== relationTo) continue;

    ids.set(String(mention.value), mention.value);
  }

  return [...ids.values()];
}

/** Plain-text converter: `convertLexicalToPlaintext({ converters: { ...MentionPlaintextConverter } })`. */
export const MentionPlaintextConverter: PlaintextConverters = {
  mention: ({ node }: { node: SerializedMentionNode }) => mentionText(node),
};

function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** HTML converter, sync or async: `<span class="mention" data-id="7">@Sam</span>`. */
export const MentionHTMLConverter: HTMLConverters = {
  mention: ({ node }: { node: SerializedMentionNode }) =>
    `<span class="mention${node.kind === 'agent' ? ' mention--agent' : ''}" data-id="${escapeHTML(String(node.value))}">${escapeHTML(mentionText(node))}</span>`,
};
