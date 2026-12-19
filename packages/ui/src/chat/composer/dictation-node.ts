import {
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isTextNode,
  type EditorConfig,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedTextNode,
  SKIP_DOM_SELECTION_TAG,
  SKIP_SELECTION_FOCUS_TAG,
  TextNode,
} from 'lexical';

import { joinWords, type TranscriptionUpdate } from '../dictation.js';
import type { ComposerDictation } from './context.js';

/** A dictation's unsettled words while it runs: faded, and left out of the prompt. */
export class DictationTextNode extends TextNode {
  static getType() {
    return 'frogbot-dictation';
  }

  static clone(node: DictationTextNode) {
    return new DictationTextNode(node.__text, node.__key);
  }

  static importJSON(json: SerializedTextNode) {
    return new DictationTextNode(json.text).updateFromJSON(json);
  }

  createDOM(config: EditorConfig) {
    const element = super.createDOM(config);

    element.classList.add('fb-composer__partial');

    return element;
  }

  canInsertTextBefore() {
    return false;
  }

  canInsertTextAfter() {
    return false;
  }
}

export function $isPartialText(node: LexicalNode | null | undefined) {
  return node instanceof DictationTextNode;
}

function $textBeforeCaret() {
  const selection = $getSelection();

  if (!$isRangeSelection(selection)) return $getRoot().getTextContent();

  const { anchor } = selection;
  const node = anchor.getNode();

  if (anchor.type === 'text') {
    const before = node.getTextContent().slice(0, anchor.offset);

    return before || (node.getPreviousSibling()?.getTextContent() ?? '');
  }

  return $isElementNode(node)
    ? (node.getChildAtIndex(anchor.offset - 1)?.getTextContent() ?? '')
    : '';
}

function $lead() {
  const before = $textBeforeCaret().slice(-1);

  return before && !/\s/.test(before) ? ' ' : '';
}

/**
 * The composer's record of a dictation: its settled words, its faded tail, and where the next words
 * go: before `next`, or at the end of `parent` when `next` is null. Settled words are plain text the
 * person can edit mid-dictation, and stay unmerged until it ends, so whatever they type right after
 * the words stays before the next ones.
 */
export type DictationRange = {
  words: readonly NodeKey[];
  tail: readonly NodeKey[];
  parent: NodeKey;
  next: NodeKey | null;
  written: string;
  lead: string;
};

function $nodes(keys: readonly NodeKey[]) {
  return keys
    .map((key) => $getNodeByKey(key))
    .filter((node): node is TextNode => $isTextNode(node) && node.isAttached());
}

function $place(range: DictationRange | undefined, nodes: readonly LexicalNode[]) {
  const parent = range && $getNodeByKey(range.parent);
  const next = range?.next ? $getNodeByKey(range.next) : null;

  if (
    $isElementNode(parent) &&
    parent.isAttached() &&
    (!range?.next || (next?.isAttached() && next.getParent()?.is(parent)))
  ) {
    nodes.forEach((node) => (next ? next.insertBefore(node) : parent.append(node)));

    return;
  }

  const selection = $getSelection();

  ($isRangeSelection(selection) ? selection : $getRoot().selectEnd()).insertNodes([...nodes]);
}

/**
 * Writes the words settled since the last update as plain text, then the unsettled tail as a faded
 * `DictationTextNode`, after the dictation's last words, or at the caret for its first ones.
 */
export function $writeDictation(
  range: DictationRange | undefined,
  { partial, text }: TranscriptionUpdate,
): DictationRange {
  const lead = range ? range.lead : $lead();
  const written = range?.written ?? '';
  const settled = text ? joinWords(lead, text) : written;
  const added = settled.slice(written.length);
  const tail = !partial.trim() ? '' : settled ? partial : joinWords(lead, partial);
  const word = added ? $createTextNode(added).toggleUnmergeable() : undefined;
  const node = tail ? new DictationTextNode(tail) : undefined;
  const nodes = [word, node].filter((each): each is TextNode => Boolean(each));

  $nodes(range?.tail ?? []).forEach((each) => each.remove());
  if (nodes.length) $place(range, nodes);

  const last = nodes.at(-1);

  last?.selectEnd();

  return {
    words: word ? [...(range?.words ?? []), word.getKey()] : (range?.words ?? []),
    tail: node ? [node.getKey()] : [],
    parent: last?.getParentOrThrow().getKey() ?? range?.parent ?? $getRoot().getKey(),
    next: last ? (last.getNextSibling()?.getKey() ?? null) : (range?.next ?? null),
    written: settled,
    lead,
  };
}

/** Ends a dictation: drops its unsettled tail, lets its words merge, and puts the caret after them. */
export function $settleDictation(range: DictationRange) {
  $nodes(range.tail).forEach((node) => node.remove());

  const words = $nodes(range.words);
  const parent = $getNodeByKey(range.parent);
  const next = range.next ? $getNodeByKey(range.next) : null;

  if (words.length && next?.isAttached()) next.selectPrevious();
  else if (words.length && $isElementNode(parent) && parent.isAttached()) parent.selectEnd();
  words.forEach((node) => node.isUnmergeable() && node.toggleUnmergeable());
}

/**
 * The composer's side of the mic. Updates write after the dictation's last words; the first makes
 * the undo step and the rest merge into it, so one undo removes a whole dictation. An update with no
 * open dictation, as the file path sends, is written and settled at once.
 */
export function createComposerDictation(
  editor: () => LexicalEditor | null,
  onChange: (shown: boolean) => void,
): ComposerDictation & { finish: () => boolean; claim: (keys: NodeKey[]) => NodeKey[] } {
  let run: { finish?: () => void; range?: DictationRange } = {};

  return {
    finish: () => {
      const { finish } = run;

      finish?.();

      return Boolean(finish);
    },
    claim: (keys) => {
      if (!run.finish) return keys;
      if (run.range && keys.join() !== run.range.tail.join()) {
        run.range = { ...run.range, tail: keys };
      }

      return [];
    },
    open: (finish) => {
      run = { finish };
    },
    close: () => {
      const { finish, range } = run;

      if (!finish) return;
      run = {};
      onChange(false);
      if (!range) return;

      editor()?.update(() => $settleDictation(range), {
        discrete: true,
        tag: [HISTORY_MERGE_TAG, SKIP_SELECTION_FOCUS_TAG],
      });
    },
    write: (update) => {
      const current = run;

      if (current.finish && (update.text || update.partial)) onChange(true);

      editor()?.update(
        () => {
          const range = $writeDictation(current.range, update);

          if (current.finish) current.range = range;
          else $settleDictation(range);
        },
        {
          discrete: true,
          tag: [current.range ? HISTORY_MERGE_TAG : HISTORY_PUSH_TAG, SKIP_DOM_SELECTION_TAG],
        },
      );
    },
  };
}

/**
 * Hands every faded word in the editor to `claim`, which keeps them as the open dictation's tail
 * and returns the ones to drop. An undo can bring back a tail from a step typed mid-dictation: the
 * open dictation takes it back, and with none open it goes.
 */
export function registerStrayDictation(
  editor: LexicalEditor,
  claim: (keys: NodeKey[]) => NodeKey[],
) {
  return editor.registerUpdateListener(({ editorState }) => {
    const words = editorState.read(() =>
      $getRoot()
        .getAllTextNodes()
        .filter((node) => node instanceof DictationTextNode)
        .map((node) => node.getKey()),
    );

    const stray = words.length ? claim(words) : [];

    if (!stray.length) return;

    editor.update(() => $nodes(stray).forEach((node) => node.remove()), {
      discrete: true,
      tag: [HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG],
    });
  });
}
