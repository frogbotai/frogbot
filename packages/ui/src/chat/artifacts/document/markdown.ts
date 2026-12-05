import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  type Transformer,
} from '@lexical/markdown';

import { composeFeatures, type DocumentFeature } from './features.js';
import { footnotesFeature } from './footnotes.js';
import { gfmFeature } from './gfm.js';
import { recordLinksFeature } from './record-links.js';

let transformers: readonly Transformer[] = [];

/** The document editor's features: GFM, footnotes and record links. */
export const documentFeatures: readonly DocumentFeature[] = [
  footnotesFeature,
  gfmFeature(() => transformers),
  recordLinksFeature,
];

const composed = composeFeatures(documentFeatures);

transformers = composed.transformers;

export const documentNodes = composed.nodes;

export const documentTransformers = composed.transformers;

/** The transformers that fire as markdown shortcuts while a person types. */
export const documentShortcutTransformers = composed.shortcuts;

/** Replaces the editor's content with `markdown`. Call inside `editor.update`. */
export function $importDocument(markdown: string): void {
  $convertFromMarkdownString(markdown, [...documentTransformers]);
}

/** The editor's content as markdown. Call inside `editor.read` or `editor.update`. */
export function $exportDocument(): string {
  return $convertToMarkdownString([...documentTransformers]);
}
