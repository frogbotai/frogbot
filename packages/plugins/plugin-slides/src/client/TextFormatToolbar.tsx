'use client';

import './TextFormatToolbar.css';

import { CheckIcon, LinkIcon, MinusIcon, PlusSignIcon } from '@frogbotai/ui/icons';
import { useEffect, useRef, useState } from 'react';

export type TextFormatToolbarProps = {
  below: boolean;
  onBumpFontSize: (delta: number) => void;
  onAlign: (align: string) => void;
  onCommit: () => void;
};

const marks = [
  { command: 'bold', label: 'Bold', glyph: <strong>B</strong> },
  { command: 'italic', label: 'Italic', glyph: <em>I</em> },
  { command: 'underline', label: 'Underline', glyph: <u>U</u> },
  { command: 'strikeThrough', label: 'Strikethrough', glyph: <s>S</s> },
];

function activeMarks() {
  return marks
    .filter(({ command }) => document.queryCommandState?.(command))
    .map(({ command }) => command);
}

/** A compact alignment sample shared by inline formatting and the inspector. */
export function AlignmentSample({ align }: { align: string }) {
  return <span aria-hidden className="fb-slides-alignment" data-align={align} />;
}

/** Keep the text selection while using the controls, including the link field. */
export function TextFormatToolbar({
  below,
  onAlign,
  onBumpFontSize,
  onCommit,
}: TextFormatToolbarProps) {
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [active, setActive] = useState<string[]>([]);
  const [alignment, setAlignment] = useState('left');
  const savedRange = useRef<Range | undefined>(undefined);
  const linkInput = useRef<HTMLInputElement>(null);
  const linkOpen = linkUrl !== null;

  useEffect(() => {
    if (linkOpen) linkInput.current?.focus();
  }, [linkOpen]);

  useEffect(() => {
    const update = () => {
      const node = window.getSelection()?.anchorNode;
      const el = node instanceof Element ? node : node?.parentElement;
      const editing = el?.closest('[contenteditable="true"]');

      if (!editing?.closest('.fb-slides-canvas-content')) return;

      const value = getComputedStyle(editing).textAlign;

      setAlignment(value === 'start' || !value ? 'left' : value);
      setActive(activeMarks());
    };

    update();
    document.addEventListener('selectionchange', update);

    return () => document.removeEventListener('selectionchange', update);
  }, []);

  const url = linkUrl?.trim() ?? '';
  const validLink = /^https?:\/\/\S+$/i.test(url);

  const closeLink = (apply: boolean) => {
    const selection = window.getSelection();
    const range = savedRange.current;

    if (range && selection) {
      const node = range.startContainer;
      const target = node instanceof Element ? node : node.parentElement;

      target?.closest<HTMLElement>('[contenteditable="true"]')?.focus();
      selection.removeAllRanges();
      selection.addRange(range);
      if (apply && validLink) document.execCommand('createLink', false, url);
    }

    savedRange.current = undefined;
    setLinkUrl(null);
  };

  return (
    <div
      aria-label="Text formatting"
      className="fb-slides-text-toolbar"
      data-below={below}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
      role="toolbar"
    >
      <div className="fb-slides-text-toolbar__actions">
        {marks.map(({ command, label, glyph }) => (
          <button
            className="fb-slide-none"
            aria-label={label}
            aria-pressed={active.includes(command)}
            key={command}
            onClick={() => {
              document.execCommand(command, false);
              setActive(activeMarks());
            }}
            title={label}
            type="button"
          >
            {glyph}
          </button>
        ))}
        <span className="fb-slides-text-toolbar__sep" />
        <button
          className="fb-slide-none"
          aria-label="Smaller text"
          onClick={() => onBumpFontSize(-4)}
          title="Smaller text"
          type="button"
        >
          <MinusIcon aria-hidden size={16} />
        </button>
        <button
          className="fb-slide-none"
          aria-label="Bigger text"
          onClick={() => onBumpFontSize(4)}
          title="Bigger text"
          type="button"
        >
          <PlusSignIcon aria-hidden size={16} />
        </button>
        <span className="fb-slides-text-toolbar__sep" />
        {['left', 'center', 'right'].map((align) => (
          <button
            className="fb-slide-none"
            aria-label={`Align ${align}`}
            aria-pressed={alignment === align}
            key={align}
            onClick={() => {
              setAlignment(align);
              onAlign(align);
            }}
            title={`Align ${align}`}
            type="button"
          >
            <AlignmentSample align={align} />
          </button>
        ))}
        <span className="fb-slides-text-toolbar__sep" />
        <button
          className="fb-slide-none"
          aria-expanded={linkUrl !== null}
          aria-label="Insert link"
          onClick={() => {
            if (linkUrl !== null) return closeLink(false);

            const selection = window.getSelection();

            savedRange.current = selection?.rangeCount
              ? selection.getRangeAt(0).cloneRange()
              : undefined;

            setLinkUrl('');
          }}
          title="Insert link"
          type="button"
        >
          <LinkIcon aria-hidden size={16} />
        </button>
      </div>
      <button
        className="fb-slides-text-toolbar__done fb-slide-up-1"
        aria-label="Done editing"
        onClick={onCommit}
        title="Done editing (Esc)"
        type="button"
      >
        <CheckIcon aria-hidden size={17} />
      </button>
      {linkUrl !== null ? (
        <div className="fb-slides-link-popover">
          <input
            aria-label="Link URL"
            ref={linkInput}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter' && validLink) closeLink(true);

              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeLink(false);
              }
            }}
            placeholder="https://…"
            type="url"
            value={linkUrl}
          />
          <button
            className="fb-slide-up-1"
            disabled={!validLink}
            onClick={() => closeLink(true)}
            type="button"
          >
            Apply
          </button>
        </div>
      ) : null}
    </div>
  );
}
