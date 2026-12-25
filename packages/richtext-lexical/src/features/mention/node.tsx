import {
  $applyNodeReplacement,
  DecoratorNode,
  type DOMConversionMap,
  type DOMExportOutput,
  type LexicalNode,
  type NodeKey,
} from '@payloadcms/richtext-lexical/lexical';
import type { JSX } from 'react';

import {
  type MentionData,
  mentionInitials,
  mentionLabel,
  mentionText,
  newChipId,
  type SerializedMentionNode,
} from './shared.js';

function chipData(data: MentionData): MentionData {
  const { chipId, kind, label, relationTo, value } = data;

  return {
    chipId: chipId || newChipId(),
    ...(kind === 'agent' ? { kind } : {}),
    label,
    ...(kind !== 'agent' && relationTo ? { relationTo } : {}),
    value,
  };
}

/** An inline mention of a record or an agent, shown as a chip with initials and the name. */
export class MentionNode extends DecoratorNode<JSX.Element> {
  __data: MentionData;

  constructor(data: MentionData, key?: NodeKey) {
    super(key);
    this.__data = data;
  }

  static override getType(): string {
    return 'mention';
  }

  static override clone(node: MentionNode): MentionNode {
    return new MentionNode(node.__data, node.__key);
  }

  static override importJSON(serialized: SerializedMentionNode): MentionNode {
    return $createMentionNode(serialized);
  }

  static override importDOM(): DOMConversionMap<HTMLSpanElement> {
    return {
      span: (element) =>
        element.hasAttribute('data-mention-id')
          ? {
              conversion: () => ({
                node: $createMentionNode({
                  chipId: element.getAttribute('data-mention-chip') ?? undefined,
                  kind: element.getAttribute('data-mention-kind') === 'agent' ? 'agent' : undefined,
                  label: (element.textContent ?? '').replace(/^@/, ''),
                  relationTo: element.getAttribute('data-mention-relation-to') ?? undefined,
                  value: element.getAttribute('data-mention-id') ?? '',
                }),
              }),
              priority: 2,
            }
          : null,
    };
  }

  override exportJSON(): SerializedMentionNode {
    return { ...this.getData(), type: 'mention', version: 1 };
  }

  override exportDOM(): DOMExportOutput {
    const element = document.createElement('span');
    const { chipId, kind, relationTo, value } = this.__data;

    element.setAttribute('data-mention-id', String(value));
    if (chipId) element.setAttribute('data-mention-chip', chipId);
    if (kind) element.setAttribute('data-mention-kind', kind);
    if (relationTo) element.setAttribute('data-mention-relation-to', relationTo);
    element.textContent = mentionText(this.__data);

    return { element };
  }

  override createDOM(): HTMLElement {
    const element = document.createElement('span');

    element.className = mentionClass('fb-mention', this.__data);

    return element;
  }

  override updateDOM(): false {
    return false;
  }

  override isInline(): true {
    return true;
  }

  override getTextContent(): string {
    return mentionText(this.__data);
  }

  getData(): MentionData {
    return this.getLatest().__data;
  }

  override decorate(): JSX.Element {
    return <MentionChip {...this.__data} />;
  }
}

/** The chip's class: `fb-mention--agent` for an agent, `fb-mention--denied` for "No access". */
export function mentionClass(base: string, data: Pick<MentionData, 'kind' | 'label'>): string {
  if (data.kind === 'agent') return `${base} ${base}--agent`;

  return data.label ? base : `${base} ${base}--denied`;
}

/** A mention as a chip: an initials circle and the name, or "No access" alone. */
export function MentionChip(data: Pick<MentionData, 'kind' | 'label' | 'value'>) {
  const label = mentionLabel(data);
  const denied = data.kind !== 'agent' && !data.label;

  return (
    <>
      {denied ? null : (
        <span aria-hidden className="fb-mention__avatar">
          {mentionInitials(label)}
        </span>
      )}
      <span className="fb-mention__name">{label}</span>
    </>
  );
}

/** Creates a mention node for `data`, with a new `chipId` when it has none. */
export function $createMentionNode(data: MentionData): MentionNode {
  return $applyNodeReplacement(new MentionNode(chipData(data)));
}

/** Whether `node` is a mention. */
export function $isMentionNode(node: LexicalNode | null | undefined): node is MentionNode {
  return node instanceof MentionNode;
}
