import { LinkNode, type SerializedLinkNode } from '@lexical/link';
import type { EditorConfig } from 'lexical';

import type { DocumentFeature } from './features.js';

const RECORD_PREFIX = 'record:';

/** A record link's target, `record:<collection>/<id>`, when `url` is one. */
export function recordFromUrl(url: string): { collection: string; id: string } | undefined {
  if (!url.startsWith(RECORD_PREFIX)) return undefined;

  const path = url.slice(RECORD_PREFIX.length);
  const slash = path.indexOf('/');

  if (slash < 1 || slash === path.length - 1) return undefined;

  return { collection: path.slice(0, slash), id: path.slice(slash + 1) };
}

/** A link that shows `record:<collection>/<id>` targets as chips. Every other link renders as usual. */
export class RecordLinkNode extends LinkNode {
  static override getType(): string {
    return 'record-link';
  }

  static override clone(node: RecordLinkNode): RecordLinkNode {
    return new RecordLinkNode(
      node.__url,
      { rel: node.__rel, target: node.__target, title: node.__title },
      node.__key,
    );
  }

  static override importJSON(serialized: SerializedLinkNode): RecordLinkNode {
    return new RecordLinkNode(serialized.url).updateFromJSON(serialized);
  }

  override createDOM(config: EditorConfig): HTMLAnchorElement {
    const element = super.createDOM(config) as HTMLAnchorElement;
    const record = recordFromUrl(this.__url);

    if (record) {
      element.classList.add('fb-document__record');
      element.dataset.collection = record.collection;
      element.dataset.id = record.id;
      element.removeAttribute('href');
    }

    return element;
  }

  override updateDOM(previous: this, element: HTMLAnchorElement, config: EditorConfig): boolean {
    return previous.__url !== this.__url || super.updateDOM(previous, element, config);
  }
}

/** Record links, `[label](record:<collection>/<id>)`, shown as chips. Needs the GFM feature's links. */
export const recordLinksFeature: DocumentFeature = {
  key: 'record-links',
  nodes: [
    RecordLinkNode,
    {
      replace: LinkNode,
      with: (node: LinkNode) =>
        new RecordLinkNode(node.getURL(), {
          rel: node.getRel(),
          target: node.getTarget(),
          title: node.getTitle(),
        }),
      withKlass: RecordLinkNode,
    },
  ],
  transformers: [],
};
