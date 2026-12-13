'use client';

import { CheckListPlugin } from '@lexical/react/LexicalCheckListPlugin';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { TablePlugin } from '@lexical/react/LexicalTablePlugin';
import {
  $getSelection,
  $isRangeSelection,
  CLEAR_HISTORY_COMMAND,
  type EditorThemeClasses,
} from 'lexical';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { DocumentTableTools } from './document-table.js';
import { DocumentToolbar } from './document-toolbar.js';
import { isLinkAddress } from './link-address.js';
import {
  $exportDocument,
  $importDocument,
  documentNodes,
  documentShortcutTransformers,
} from './markdown.js';

const HYDRATE = 'fb-document-hydrate';

export const DOCUMENT_SELECTION_LIMIT = 2000;

const theme: EditorThemeClasses = {
  paragraph: 'fb-document__paragraph',
  heading: {
    h1: 'fb-document__h1',
    h2: 'fb-document__h2',
    h3: 'fb-document__h3',
    h4: 'fb-document__h4',
  },
  quote: 'fb-document__quote',
  list: {
    ul: 'fb-document__ul',
    ol: 'fb-document__ol',
    listitem: 'fb-document__li',
    listitemChecked: 'fb-document__li--checked',
    listitemUnchecked: 'fb-document__li--unchecked',
    nested: { listitem: 'fb-document__li--nested' },
  },
  code: 'fb-document__code',
  link: 'fb-document__link',
  table: 'fb-document__table',
  tableCell: 'fb-document__cell',
  tableCellHeader: 'fb-document__cell--header',
  hr: 'fb-document__rule',
  text: {
    bold: 'fb-document__bold',
    italic: 'fb-document__italic',
    strikethrough: 'fb-document__strike',
    code: 'fb-document__inline-code',
  },
};

function MarkdownSync({
  markdown,
  onChange,
  onSelection,
}: {
  markdown: string;
  onChange: (markdown: string) => void;
  onSelection: (selection: string | undefined) => void;
}) {
  const [editor] = useLexicalComposerContext();
  const last = useRef(markdown);
  const callbacks = useRef({ onChange, onSelection });

  useEffect(() => {
    callbacks.current = { onChange, onSelection };
  });

  useLayoutEffect(() => {
    if (markdown === last.current) return;

    last.current = markdown;
    editor.update(() => $importDocument(markdown), { discrete: true, tag: HYDRATE });
    editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
  }, [editor, markdown]);

  useLayoutEffect(() => {
    let selection: string | undefined;

    return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, editorState, tags }) => {
      const selected = editorState.read(() => {
        const current = $getSelection();

        return $isRangeSelection(current)
          ? current.getTextContent().slice(0, DOCUMENT_SELECTION_LIMIT).trim() || undefined
          : undefined;
      });

      if (selected !== selection) {
        selection = selected;
        queueMicrotask(() => callbacks.current.onSelection(selected));
      }

      if (tags.has(HYDRATE) || (dirtyElements.size === 0 && dirtyLeaves.size === 0)) return;

      const next = editorState.read($exportDocument);

      if (next === last.current) return;

      last.current = next;
      queueMicrotask(() => callbacks.current.onChange(next));
    });
  }, [editor]);

  return null;
}

/** The document kind's rich editor: GitHub-flavored markdown in, markdown out on a person's edits. */
export function DocumentEditor({
  markdown,
  onAsk,
  onChange,
  onSelection,
}: {
  markdown: string;
  /** Shows Ask on the selection toolbar, such as to move focus to the chat. */
  onAsk?: () => void;
  onChange: (markdown: string) => void;
  onSelection: (selection: string | undefined) => void;
}) {
  return (
    <LexicalComposer
      initialConfig={{
        namespace: 'FrogBotDocument',
        nodes: [...documentNodes],
        theme,
        editorState: () => $importDocument(markdown),
        onError: (error) => {
          throw error;
        },
      }}
    >
      <RichTextPlugin
        ErrorBoundary={LexicalErrorBoundary}
        contentEditable={<ContentEditable ariaLabel="Document" className="fb-document__editable" />}
      />
      <HistoryPlugin />
      <ListPlugin />
      <CheckListPlugin />
      <LinkPlugin validateUrl={isLinkAddress} />
      <TablePlugin />
      <MarkdownShortcutPlugin transformers={[...documentShortcutTransformers]} />
      <MarkdownSync markdown={markdown} onChange={onChange} onSelection={onSelection} />
      <DocumentToolbar {...(onAsk ? { onAsk } : {})} />
      <DocumentTableTools />
    </LexicalComposer>
  );
}
