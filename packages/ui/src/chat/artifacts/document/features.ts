import type { Transformer } from '@lexical/markdown';
import type { Klass, LexicalNode, LexicalNodeReplacement } from 'lexical';

/**
 * One capability of the document editor: the nodes it adds and the markdown syntax that reads and
 * writes them. The editor is built from a list of features, so a new one adds its own syntax
 * without touching the rest.
 */
export type DocumentFeature = {
  key: string;
  nodes: readonly (Klass<LexicalNode> | LexicalNodeReplacement)[];
  /** Read in order; a text match listed earlier wins over a later one. */
  transformers: readonly Transformer[];
};

/** The nodes and transformers of `features`, in order. */
export function composeFeatures(features: readonly DocumentFeature[]) {
  return {
    nodes: features.flatMap(({ nodes }) => nodes),
    transformers: features.flatMap(({ transformers }) => transformers),
  };
}
