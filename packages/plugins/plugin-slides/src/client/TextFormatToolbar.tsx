'use client';

import { useRef, useState } from 'react';

export type TextFormatToolbarProps = {
  below: boolean;
  onBumpFontSize: (delta: number) => void;
  onCommit: () => void;
};

/** Floating rich-text toolbar shown above an actively inline-edited text box on the slide canvas. */
export function TextFormatToolbar({ below, onBumpFontSize, onCommit }: TextFormatToolbarProps) {
  const [linkPromptOpen, setLinkPromptOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const savedRange = useRef<Range | undefined>(undefined);

  const execTextCommand = (command: string, value?: string) => {
    document.execCommand(command, false, value);
  };

  const applyInlineLink = () => {
    const trimmed = linkUrl.trim();

    if (/^https?:\/\//i.test(trimmed)) {
      const selection = window.getSelection();

      if (savedRange.current && selection) {
        selection.removeAllRanges();
        selection.addRange(savedRange.current);
        document.execCommand('createLink', false, trimmed);
      }
    }

    setLinkPromptOpen(false);
    setLinkUrl('');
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
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('bold')}
          title="Bold (⌘B)"
          type="button"
        >
          <strong>B</strong>
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('italic')}
          title="Italic (⌘I)"
          type="button"
        >
          <em>I</em>
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('underline')}
          title="Underline (⌘U)"
          type="button"
        >
          <u>U</u>
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('strikeThrough')}
          title="Strikethrough"
          type="button"
        >
          <s>S</s>
        </button>
        <span className="fb-slides-text-toolbar__sep" />
        <button
          className="fb-slide-up-1"
          onClick={() => onBumpFontSize(-4)}
          title="Smaller text"
          type="button"
        >
          A−
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => onBumpFontSize(4)}
          title="Bigger text"
          type="button"
        >
          A+
        </button>
        <span className="fb-slides-text-toolbar__sep" />
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('justifyLeft')}
          title="Align left"
          type="button"
        >
          L
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('justifyCenter')}
          title="Align center"
          type="button"
        >
          C
        </button>
        <button
          className="fb-slide-up-1"
          onClick={() => execTextCommand('justifyRight')}
          title="Align right"
          type="button"
        >
          R
        </button>
        <span className="fb-slides-text-toolbar__sep" />
        <button
          className="fb-slide-up-1"
          onClick={() => {
            const selection = window.getSelection();

            savedRange.current = selection?.rangeCount
              ? selection.getRangeAt(0).cloneRange()
              : undefined;

            setLinkPromptOpen((v) => !v);
          }}
          title="Insert link"
          type="button"
        >
          Link
        </button>
      </div>
      <button className="fb-slide-up-1" onClick={onCommit} title="Done editing (Esc)" type="button">
        Done
      </button>
      {linkPromptOpen ? (
        <div className="fb-slides-link-popover">
          <input
            aria-label="Link URL"
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyInlineLink();
            }}
            placeholder="https://…"
            type="url"
            value={linkUrl}
          />
          <button className="fb-slide-up-1" onClick={applyInlineLink} type="button">
            Apply
          </button>
        </div>
      ) : null}
    </div>
  );
}
