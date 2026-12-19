'use client';

import { type KeyboardEvent, type MouseEvent, useCallback, useEffect, useState } from 'react';

import { useSidePanel } from '../../../components/side-panel-host.js';
import { isAbort, saveFileLabel, useChatExtensions } from '../../extensions.js';
import { Markdown } from '../../markdown.js';
import { recordEntry } from '../../panel/entries.js';
import { useChatProvider } from '../../provider.js';
import type { ArtifactActionContext, ArtifactViewProps } from '../types.js';
import { DocumentEditor } from './document-editor.js';

const SAVED_NOTICE_MS = 4000;

function markdownOf(content: unknown): string {
  return typeof content === 'string' ? content : '';
}

function settledMarkdown(markdown: string): string {
  const start = markdown.lastIndexOf('\n') + 1;
  const last = markdown.slice(start).trim();

  return last.startsWith('|') && !last.endsWith('|') ? markdown.slice(0, start) : markdown;
}

function fileOf({ content, title }: { content: unknown; title: string | null }): File {
  return new File([markdownOf(content)], fileName(title), { type: 'text/markdown' });
}

function fileName(title: string | null): string {
  const base = (title ?? 'document').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'document';

  return `${base}.md`;
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');

  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * The built-in `document` kind: markdown shown in a GitHub-flavored markdown editor, rendered as
 * plain markdown while the agent streams it. The ••• menu toggles a Source view and downloads it,
 * or saves it to the app's files when there are any.
 */
export function DocumentArtifact({
  content,
  focusComposer,
  readOnly,
  setActions,
  setContent,
  setPanelContext,
  streaming,
}: ArtifactViewProps<string>) {
  const provider = useChatProvider();
  const panel = useSidePanel();
  const [source, setSource] = useState(false);
  const [saved, setSaved] = useState<'saving' | 'saved' | 'failed'>();
  const markdown = markdownOf(content);
  const saveFile = provider?.manifest?.files ? provider.adapter.saveFile : undefined;
  const saveLabel = saveFileLabel(useChatExtensions());

  useEffect(() => {
    setActions([
      { label: source ? 'Rich text' : 'Source', onSelect: () => setSource((shown) => !shown) },
      { label: 'Download markdown', onSelect: (context) => download(fileOf(context)) },
      ...(saveFile
        ? [
            {
              label: saveLabel,
              onSelect: (context: ArtifactActionContext<string>) => {
                setSaved('saving');

                saveFile(fileOf(context)).then(
                  () => setSaved('saved'),
                  (error: unknown) => setSaved(isAbort(error) ? undefined : 'failed'),
                );
              },
            },
          ]
        : []),
    ]);
  }, [saveFile, saveLabel, setActions, source]);

  useEffect(() => {
    if (saved !== 'saved' && saved !== 'failed') return;

    const timer = setTimeout(() => setSaved(undefined), SAVED_NOTICE_MS);

    return () => clearTimeout(timer);
  }, [saved]);

  const onSelection = useCallback(
    (selection: string | undefined) => setPanelContext(selection ? { selection } : undefined),
    [setPanelContext],
  );

  const openRecord = (event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>) => {
    if ('key' in event && event.key !== 'Enter') return;

    const chip = (event.target as HTMLElement).closest<HTMLElement>('.fb-document__record');
    const { collection, id } = chip?.dataset ?? {};

    if (!chip || !collection || !id || !panel) return;

    event.preventDefault();

    void panel.open(recordEntry({ collection, id, label: chip.textContent || id }), {
      from: 'panel',
    });
  };

  return (
    <div
      className="fb-document"
      data-streaming={streaming || undefined}
      onClick={openRecord}
      onKeyDown={openRecord}
    >
      {saved ? (
        <p className="fb-document__saved" role="status">
          {saved === 'saving'
            ? 'Saving to Files…'
            : saved === 'saved'
              ? 'Saved to Files.'
              : "Couldn't save to Files."}
        </p>
      ) : null}
      {streaming ? (
        <Markdown>{settledMarkdown(markdown)}</Markdown>
      ) : source ? (
        <textarea
          aria-label="Markdown source"
          className="fb-document__source"
          onChange={(event) => setContent(event.target.value)}
          readOnly={readOnly}
          spellCheck={false}
          value={markdown}
        />
      ) : readOnly ? (
        <Markdown>{markdown}</Markdown>
      ) : (
        <DocumentEditor
          markdown={markdown}
          onChange={setContent}
          onSelection={onSelection}
          {...(focusComposer ? { onAsk: focusComposer } : {})}
        />
      )}
    </div>
  );
}
