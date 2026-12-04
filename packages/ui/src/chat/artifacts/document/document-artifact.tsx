'use client';

import { type KeyboardEvent, type MouseEvent, useCallback, useEffect, useState } from 'react';

import { useSidePanel } from '../../../components/side-panel-host.js';
import { Markdown } from '../../markdown.js';
import { recordEntry } from '../../panel/entries.js';
import { useChatProvider } from '../../provider.js';
import type { ArtifactViewProps } from '../types.js';
import { DocumentEditor } from './document-editor.js';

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
  artifact,
  content,
  setActions,
  setContent,
  setPanelContext,
  streaming,
}: ArtifactViewProps<string>) {
  const provider = useChatProvider();
  const panel = useSidePanel();
  const [source, setSource] = useState(false);
  const [saved, setSaved] = useState<'saving' | 'saved' | 'failed'>();
  const markdown = typeof content === 'string' ? content : '';
  const saveFile = provider?.manifest?.files ? provider.adapter.saveFile : undefined;
  const title = artifact.title;

  useEffect(() => {
    const file = () => new File([markdown], fileName(title), { type: 'text/markdown' });

    setActions([
      { label: source ? 'Rich text' : 'Source', onSelect: () => setSource((shown) => !shown) },
      { label: 'Download markdown', onSelect: () => download(file()) },
      ...(saveFile
        ? [
            {
              label: 'Save to Files',
              onSelect: () => {
                setSaved('saving');

                saveFile(file()).then(
                  () => setSaved('saved'),
                  () => setSaved('failed'),
                );
              },
            },
          ]
        : []),
    ]);
  }, [markdown, saveFile, setActions, source, title]);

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
    panel.open(recordEntry({ collection, id, label: chip.textContent || id }), { from: 'panel' });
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
        <Markdown>{markdown}</Markdown>
      ) : source ? (
        <textarea
          aria-label="Markdown source"
          className="fb-document__source"
          onChange={(event) => setContent(event.target.value)}
          spellCheck={false}
          value={markdown}
        />
      ) : (
        <DocumentEditor markdown={markdown} onChange={setContent} onSelection={onSelection} />
      )}
    </div>
  );
}
