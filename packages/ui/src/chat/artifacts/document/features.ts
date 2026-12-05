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
  /**
   * Those of `transformers` that read and write markdown but never fire as a typing shortcut, such
   * as a table row, which would match as soon as its first cell is typed.
   */
  notTyped?: readonly Transformer[];
};

/** The nodes and transformers of `features`, in order, and the transformers that fire while typing. */
export function composeFeatures(features: readonly DocumentFeature[]) {
  const transformers = features.flatMap((feature) => feature.transformers);
  const notTyped = new Set(features.flatMap((feature) => feature.notTyped ?? []));

  return {
    nodes: features.flatMap(({ nodes }) => nodes),
    transformers,
    shortcuts: transformers.filter((transformer) => !notTyped.has(transformer)),
  };
}
