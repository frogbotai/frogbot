'use client';

import './MediaGallery.css';

import { Button, GlowSpinner, useSidePanel } from '@frogbotai/ui';
import { toast } from '@frogbotai/ui/admin';
import { fileEntry, recordEntry, useChatProvider } from '@frogbotai/ui/chat';
import type { ToolRendererProps } from '@frogbotai/ui/chat/tools';
import { CheckmarkCircleIcon, CloseIcon, HourglassIcon, ImageIcon } from '@frogbotai/ui/icons';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { type Choice, type Item, itemKey, useOfferChoice } from './choices.js';
import { FileMedia } from './FileMedia.js';

const ASSET = /^asset:(.+)$/;

function isItem(value: unknown): value is Item {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<Item>;

  return (
    typeof item.collection === 'string' &&
    (typeof item.id === 'string' || typeof item.id === 'number')
  );
}

function itemsOf(input: unknown): Item[] {
  const items = (input as { items?: unknown } | undefined)?.items;

  return Array.isArray(items)
    ? items.filter(isItem).map((item) => ({ ...item, alt: item.alt ?? '' }))
    : [];
}

/** Opens a candidate beside the chat: a chat file by its pointer, a record in the record panel. */
export function useOpenItem(): ((item: Item) => void) | undefined {
  const panel = useSidePanel();
  const provider = useChatProvider();

  if (!panel) return undefined;

  return (item) => {
    const asset = item.pointer && ASSET.exec(item.pointer)?.[1];

    if (asset) void panel.open(fileEntry({ id: asset, name: item.alt || `File ${item.id}` }));
    else if (provider?.recordPanel) {
      void panel.open(recordEntry({ collection: item.collection, id: item.id, label: item.alt }));
    }
  };
}

/** Presses **Use this**: one press at a time, the pressed one busy, a toast when it fails. */
export function useChoose(choice: Choice | undefined) {
  const [pressed, setPressed] = useState<string>();

  const choose = choice
    ? (item: Item) => {
        if (pressed) return;
        setPressed(itemKey(item));

        choice.choose(item).catch(() => {
          setPressed(undefined);
          toast.error('We couldn’t submit your choice. Please try again.');
        });
      }
    : undefined;

  return { pressed, choose };
}

function Card({
  children,
  icon,
  state,
  title,
}: {
  children?: ReactNode;
  icon: ReactNode;
  state: 'asking' | 'chosen' | 'closed' | 'waiting';
  title: string;
}) {
  return (
    <section className="fb-choose-media" data-state={state}>
      <header className="fb-choose-media__header">
        {icon}
        <h5 className="fb-choose-media__title">{title}</h5>
      </header>
      {children}
    </section>
  );
}

function Candidate({ index, item, children }: { index: number; item: Item; children?: ReactNode }) {
  const open = useOpenItem();
  const label = `Option ${index + 1}`;
  const media = (
    <FileMedia alt={item.alt || label} className="fb-choose-media__media" file={item} />
  );

  return (
    <li className="fb-choose-media__item">
      {open ? (
        <button
          aria-label={`Open option ${index + 1} beside the chat`}
          className="fb-choose-media__open fb-slide-none"
          type="button"
          onClick={() => open(item)}
        >
          {media}
        </button>
      ) : (
        <div className="fb-choose-media__open">{media}</div>
      )}
      <span className="fb-choose-media__label">{label}</span>
      {children}
    </li>
  );
}

/**
 * The chat card for `choose_media`. While it waits it shows the candidates side by side with
 * **Use this** under each, and offers the same choice to an open media gallery. Once answered it
 * shows the pick and is spent, as an answered question is.
 */
export function ChooseMediaCard({
  addToolOutput,
  channelLabel,
  dismiss,
  isReadonly,
  part,
}: ToolRendererProps) {
  const items = useMemo(() => itemsOf(part.input), [part.input]);
  const question = (part.input as { question?: unknown } | undefined)?.question;
  const asking = typeof question === 'string' && question ? question : 'Which one should I use?';
  const waiting = part.state === 'input-available' && !isReadonly && Boolean(addToolOutput);
  const answer = useRef(addToolOutput);

  useEffect(() => {
    answer.current = addToolOutput;
  });

  const choice = useMemo<Choice | undefined>(
    () =>
      waiting
        ? {
            items,
            choose: async (item) => {
              if (!answer.current) throw new Error('This choice was already made.');

              await answer.current({ collection: item.collection, id: item.id });
            },
          }
        : undefined,
    [items, waiting],
  );

  useOfferChoice(part.toolCallId, choice);
  const { pressed, choose } = useChoose(choice);

  if (part.state === 'output-available') {
    const chosen = isItem(part.output) ? itemKey(part.output) : undefined;
    const index = items.findIndex((item) => itemKey(item) === chosen);

    return (
      <Card
        icon={<CheckmarkCircleIcon className="fb-choose-media__icon" />}
        state="chosen"
        title={index >= 0 ? `Chose option ${index + 1}` : 'Chosen'}
      >
        {index >= 0 ? (
          <ul className="fb-choose-media__items fb-choose-media__items--one">
            <Candidate index={index} item={items[index]} />
          </ul>
        ) : null}
      </Card>
    );
  }

  if (part.state === 'output-error' || part.state === 'output-denied') {
    const reason = part.state === 'output-error' ? part.errorText : part.approval.reason;

    return (
      <Card
        icon={<CloseIcon className="fb-choose-media__icon" />}
        state="closed"
        title="Not chosen"
      >
        {reason ? <p className="fb-choose-media__reason">{reason}</p> : null}
      </Card>
    );
  }

  if (part.state === 'input-streaming' || items.length === 0) {
    return <Card icon={<GlowSpinner />} state="waiting" title="Preparing the choice" />;
  }

  if (!choice || !choose) {
    return (
      <Card
        icon={<HourglassIcon className="fb-choose-media__icon" />}
        state="waiting"
        title={channelLabel ? `Waiting for a pick in ${channelLabel}` : 'Waiting for a pick'}
      >
        <p className="fb-choose-media__question">{asking}</p>
      </Card>
    );
  }

  return (
    <Card icon={<ImageIcon className="fb-choose-media__icon" />} state="asking" title={asking}>
      <ul aria-label="Options" className="fb-choose-media__items">
        {items.map((item, index) => {
          const key = itemKey(item);

          return (
            <Candidate key={key} index={index} item={item}>
              <Button
                aria-label={`Use option ${index + 1}`}
                aria-busy={pressed === key}
                disabled={pressed !== undefined}
                size="sm"
                variant="outline"
                onClick={() => choose(item)}
              >
                {pressed === key ? 'Using…' : 'Use this'}
              </Button>
            </Candidate>
          );
        })}
      </ul>
      {dismiss ? (
        <button
          className="fb-choose-media__skip fb-slide-none"
          disabled={pressed !== undefined}
          type="button"
          onClick={() => void dismiss()}
        >
          Skip
        </button>
      ) : null}
    </Card>
  );
}
