'use client';

import './slides.css';

import { Button, useSidePanelLayer } from '@frogbotai/ui';
import type { ArtifactViewProps } from '@frogbotai/ui/chat/artifacts';
import { useEffect, useRef, useState } from 'react';

import type { SlidesContent } from './kind';

type Slide = SlidesContent['slides'][number];

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toDeck(content: unknown): SlidesContent {
  const slides = (content as { slides?: unknown } | undefined)?.slides;

  if (!Array.isArray(slides)) return { slides: [] };

  return {
    slides: slides.map((item: Partial<Slide> | undefined) => ({
      title: text(item?.title),
      body: text(item?.body),
      ...(item?.notes ? { notes: text(item.notes) } : {}),
    })),
  };
}

export function SlidesPanel({
  content,
  readOnly,
  setActions,
  setContent,
  setPanelContext,
  streaming,
}: ArtifactViewProps<SlidesContent>) {
  const deck = toDeck(content);
  const count = deck.slides.length;
  const [picked, setPicked] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const index = Math.min(picked, Math.max(count - 1, 0));
  const current = deck.slides[index];

  useEffect(() => {
    setActions([{ label: 'Present', onSelect: () => setPresenting(true) }]);
  }, [setActions]);

  useEffect(() => {
    setPanelContext(
      current
        ? { label: `Slide ${index + 1}`, selection: current.title }
        : undefined,
    );
  }, [current, index, setPanelContext]);

  useSidePanelLayer(presenting);

  useEffect(() => {
    if (!presenting) return;

    stage.current?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPresenting(false);
      if (event.key === 'ArrowRight') {
        setPicked((value) => Math.min(value + 1, count - 1));
      }

      if (event.key === 'ArrowLeft') {
        setPicked((value) => Math.max(value - 1, 0));
      }
    };

    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [count, presenting]);

  const change = (slides: Slide[]) => setContent({ slides });

  const update = (patch: Partial<Slide>) =>
    change(
      deck.slides.map((item, at) =>
        at === index ? { ...item, ...patch } : item,
      ),
    );

  const add = () => {
    change([
      ...deck.slides.slice(0, index + 1),
      { title: 'New slide', body: '' },
      ...deck.slides.slice(index + 1),
    ]);

    setPicked(index + 1);
  };

  const remove = () => change(deck.slides.filter((_, at) => at !== index));

  if (!current) {
    return (
      <p className="slides__empty">
        {streaming ? 'Writing slides…' : 'No slides yet.'}
      </p>
    );
  }

  const face = (
    <div className="slides__face">
      <h2>{current.title}</h2>
      <ul>
        {current.body
          .split('\n')
          .map((line) => line.replace(/^\s*[-*]\s*/, '').trim())
          .filter(Boolean)
          .map((line, at) => (
            <li key={at}>{line}</li>
          ))}
      </ul>
    </div>
  );

  if (presenting) {
    return (
      <div
        aria-label="Presenting"
        aria-modal="true"
        className="slides__present"
        ref={stage}
        role="dialog"
        tabIndex={-1}
      >
        {face}
        <span>
          {`${index + 1} / ${count} · Esc to exit `}
          <Button
            onClick={() => setPresenting(false)}
            size="sm"
            type="button"
            variant="ghost"
          >
            Exit
          </Button>
        </span>
      </div>
    );
  }

  return (
    <div className="slides">
      <ol className="slides__rail" aria-label="Slides">
        {deck.slides.map((item, at) => (
          <li key={at}>
            <button
              aria-current={at === index || undefined}
              onClick={() => setPicked(at)}
              type="button"
            >
              <span>{at + 1}</span>
              {item.title || 'Untitled'}
            </button>
          </li>
        ))}
      </ol>
      <div className="slides__stage">
        {face}
        {readOnly ? (
          current.notes && (
            <dl className="slides__notes">
              <dt>Notes</dt>
              <dd>{current.notes}</dd>
            </dl>
          )
        ) : (
          <>
            <label>
              Title
              <input
                readOnly={streaming}
                value={current.title}
                onChange={(event) => update({ title: event.target.value })}
              />
            </label>
            <label>
              Points, one per line
              <textarea
                readOnly={streaming}
                rows={5}
                value={current.body}
                onChange={(event) => update({ body: event.target.value })}
              />
            </label>
            <label>
              Notes
              <textarea
                readOnly={streaming}
                rows={3}
                value={current.notes ?? ''}
                onChange={(event) => update({ notes: event.target.value })}
              />
            </label>
            <div className="slides__tools">
              <Button
                disabled={streaming}
                onClick={add}
                size="sm"
                type="button"
                variant="outline"
              >
                Add slide
              </Button>
              <Button
                disabled={streaming || count < 2}
                onClick={remove}
                size="sm"
                type="button"
                variant="ghost"
              >
                Delete slide
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
