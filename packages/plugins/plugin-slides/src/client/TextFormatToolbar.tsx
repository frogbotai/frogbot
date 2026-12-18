'use client';

import { useState } from 'react';

export type TextFormatToolbarProps = {
  onBumpFontSize: (delta: number) => void;
  onCommit: () => void;
};

/** Floating rich-text toolbar shown above an actively inline-edited text box on the slide canvas. */
export function TextFormatToolbar({ onBumpFontSize, onCommit }: TextFormatToolbarProps) {
  const [linkPromptOpen, setLinkPromptOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');

  const execTextCommand = (command: string, value?: string) => {
    document.execCommand(command, false, value);
  };

  const applyInlineLink = () => {
    const trimmed = linkUrl.trim();

    if (/^https?:\/\//i.test(trimmed)) {
      document.execCommand('createLink', false, trimmed);
    }

    setLinkPromptOpen(false);
    setLinkUrl('');
  };

  return (
    <div
      aria-label="Text formatting"
      className="fb-slides-text-toolbar"
      onMouseDown={(e) => e.preventDefault()}
      role="toolbar"
    >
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
        onClick={() => setLinkPromptOpen((v) => !v)}
        title="Insert link"
        type="button"
      >
        Link
      </button>
      <button className="fb-slide-up-1" onClick={onCommit} title="Done editing (Esc)" type="button">
        Done
      </button>
      {linkPromptOpen ? (
        <div className="fb-slides-link-popover">
          <input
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
