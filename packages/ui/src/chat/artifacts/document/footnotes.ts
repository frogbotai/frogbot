import type { ElementTransformer, TextMatchTransformer } from '@lexical/markdown';
import {
  $applyNodeReplacement,
  type EditorConfig,
  ElementNode,
  type LexicalNode,
  type NodeKey,
  type SerializedElementNode,
  type SerializedTextNode,
  type Spread,
  TextNode,
} from 'lexical';

import type { DocumentFeature } from './features.js';

type SerializedFootnoteReference = Spread<{ label: string }, SerializedTextNode>;

type SerializedFootnoteDefinition = Spread<{ label: string }, SerializedElementNode>;

/** A footnote reference, `[^label]`, shown as a superscript. */
export class FootnoteReferenceNode extends TextNode {
  __label: string;

  static override getType(): string {
    return 'footnote-reference';
  }

  static override clone(node: FootnoteReferenceNode): FootnoteReferenceNode {
    return new FootnoteReferenceNode(node.__label, node.__key);
  }

  static override importJSON(serialized: SerializedFootnoteReference): FootnoteReferenceNode {
    return $createFootnoteReferenceNode(serialized.label);
  }

  constructor(label: string, key?: NodeKey) {
    super(label, key);
    this.__label = label;
  }

  override exportJSON(): SerializedFootnoteReference {
    return { ...super.exportJSON(), label: this.__label };
  }

  override createDOM(config: EditorConfig): HTMLElement {
    const element = super.createDOM(config);

    element.classList.add('fb-document__footnote-ref');

    return element;
  }

  override isTextEntity(): true {
    return true;
  }

  override canInsertTextBefore(): boolean {
    return false;
  }

  override canInsertTextAfter(): boolean {
    return false;
  }

  getLabel(): string {
    return this.getLatest().__label;
  }
}

export function $createFootnoteReferenceNode(label: string): FootnoteReferenceNode {
  return $applyNodeReplacement(new FootnoteReferenceNode(label).setMode('token'));
}

export function $isFootnoteReferenceNode(
  node: LexicalNode | null | undefined,
): node is FootnoteReferenceNode {
  return node instanceof FootnoteReferenceNode;
}

/** A footnote's text, `[^label]: text`, as its own block. */
export class FootnoteDefinitionNode extends ElementNode {
  __label: string;

  static override getType(): string {
    return 'footnote-definition';
  }

  static override clone(node: FootnoteDefinitionNode): FootnoteDefinitionNode {
    return new FootnoteDefinitionNode(node.__label, node.__key);
  }

  static override importJSON(serialized: SerializedFootnoteDefinition): FootnoteDefinitionNode {
    return $createFootnoteDefinitionNode(serialized.label).updateFromJSON(serialized);
  }

  constructor(label: string, key?: NodeKey) {
    super(key);
    this.__label = label;
  }

  override exportJSON(): SerializedFootnoteDefinition {
    return { ...super.exportJSON(), label: this.__label };
  }

  override createDOM(): HTMLElement {
    const element = document.createElement('p');

    element.className = 'fb-document__footnote';
    element.dataset.label = this.__label;

    return element;
  }

  override updateDOM(previous: this): boolean {
    return previous.__label !== this.__label;
  }

  getLabel(): string {
    return this.getLatest().__label;
  }
}

export function $createFootnoteDefinitionNode(label: string): FootnoteDefinitionNode {
  return $applyNodeReplacement(new FootnoteDefinitionNode(label));
}

export function $isFootnoteDefinitionNode(
  node: LexicalNode | null | undefined,
): node is FootnoteDefinitionNode {
  return node instanceof FootnoteDefinitionNode;
}

const FOOTNOTE_REFERENCE: TextMatchTransformer = {
  dependencies: [FootnoteReferenceNode],
  type: 'text-match',
  importRegExp: /\[\^([^\]\s]+)\](?!:)/,
  regExp: /\[\^([^\]\s]+)\]$/,
  trigger: ']',
  export: (node) => ($isFootnoteReferenceNode(node) ? `[^${node.getLabel()}]` : null),
  replace: (node, match) => {
    node.replace($createFootnoteReferenceNode(match[1] ?? ''));
  },
};

const FOOTNOTE_DEFINITION: ElementTransformer = {
  dependencies: [FootnoteDefinitionNode],
  type: 'element',
  regExp: /^\[\^([^\]\s]+)\]:\s/,
  export: (node, exportChildren) =>
    $isFootnoteDefinitionNode(node) ? `[^${node.getLabel()}]: ${exportChildren(node)}` : null,
  replace: (parent, children, match) => {
    const definition = $createFootnoteDefinitionNode(match[1] ?? '');

    definition.append(...children);
    parent.replace(definition);
  },
};

/** GFM footnotes: `[^1]` references and `[^1]: text` definitions. */
export const footnotesFeature: DocumentFeature = {
  key: 'footnotes',
  nodes: [FootnoteReferenceNode, FootnoteDefinitionNode],
  transformers: [FOOTNOTE_DEFINITION, FOOTNOTE_REFERENCE],
  notTyped: [FOOTNOTE_DEFINITION],
};
