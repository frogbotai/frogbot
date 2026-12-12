'use client';

import { useSidePanel } from '../components/side-panel-host.js';
import { AttachmentCard } from './attachment-card.js';
import type { DataPartValue } from './data-part.js';
import { localFileEntry, textKey } from './panel/entries.js';

export type PastePartData = { filename?: string; text: string };

export type PageContextPartData = {
  content: string;
  favicon?: string;
  tabId: number;
  title: string;
  url: string;
};

export type PromptPartData = { id: string; title: string };

export function isFlagPart(part: { type: string }) {
  return (
    part.type === 'data-paste' || part.type === 'data-page-context' || part.type === 'data-prompt'
  );
}

function PasteCard({ data }: { data: PastePartData }) {
  const panel = useSidePanel();
  const name = data.filename ?? 'Pasted text';

  const onOpen = panel
    ? () =>
        panel.open(
          localFileEntry(
            { blob: new Blob([data.text], { type: 'text/plain' }), name },
            textKey(data.text),
          ),
        )
    : undefined;

  return (
    <AttachmentCard
      name="Pasted text"
      state="text"
      typeLabel="PASTED"
      text={data.text}
      onOpen={onOpen}
    />
  );
}

export function renderFlagPart(part: DataPartValue) {
  if (part.type === 'data-paste') return <PasteCard data={part.data as PastePartData} />;

  if (part.type === 'data-page-context') {
    const data = part.data as PageContextPartData;

    return (
      <article data-testid="data-page-context" className="fb-flag-part fb-flag-part--page-context">
        <div className="fb-flag-part__header">
          {data.favicon && <img src={data.favicon} alt="" className="fb-flag-part__favicon" />}
          <strong>{data.title}</strong>
        </div>
        <a href={data.url} className="fb-flag-part__url">
          {data.url}
        </a>
        <p className="fb-flag-part__content">{data.content}</p>
      </article>
    );
  }

  const data = part.data as PromptPartData;

  return (
    <div data-testid="data-prompt" className="fb-flag-part fb-flag-part--prompt">
      <div className="fb-flag-part__preview fb-flag-part__preview--prompt">{data.title}</div>
      <div className="fb-flag-part__label">PROMPT</div>
    </div>
  );
}
