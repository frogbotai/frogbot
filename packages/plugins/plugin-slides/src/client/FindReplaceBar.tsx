'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import type { SlidesDeck } from '../schema.js';

export type FindMatch = {
  slideIndex: number;
  slideId: string;
  occurrences: number;
};

export type FindReplaceBarProps = {
  deck: SlidesDeck;
  currentSlideIndex: number;
  readOnly: boolean;
  onJumpToSlide: (slideIndex: number) => void;
  onUpdateDeck: (nextDeck: SlidesDeck) => void;
  onClose: () => void;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceInSlideText(
  html: string,
  find: string,
  replace: string,
  matchCase: boolean,
  all: boolean,
): { html: string; count: number } {
  if (!find || typeof DOMParser === 'undefined') return { html, count: 0 };

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const section = doc.body.querySelector('section');

  if (!section) return { html, count: 0 };

  const flags = `${all ? 'g' : ''}${matchCase ? '' : 'i'}`;
  const regex = new RegExp(escapeRegExp(find), flags);
  const walker = doc.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  let count = 0;

  let node = walker.nextNode();

  while (node) {
    const parentTag = node.parentElement?.tagName.toLowerCase();

    if (parentTag !== 'style' && parentTag !== 'script' && node.nodeValue) {
      const value = node.nodeValue;

      if (regex.test(value)) {
        regex.lastIndex = 0;

        if (all) {
          const matches = value.match(new RegExp(escapeRegExp(find), matchCase ? 'g' : 'gi'));

          count += matches?.length ?? 0;
          node.nodeValue = value.replace(regex, () => replace);
        } else if (count === 0) {
          count = 1;
          node.nodeValue = value.replace(regex, () => replace);
          break;
        }
      }
    }

    node = walker.nextNode();
  }

  return { html: section.outerHTML, count };
}

function countInSlideText(html: string, find: string, matchCase: boolean): number {
  if (!find) return 0;

  const textOnly = html.replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const re = new RegExp(escapeRegExp(find), matchCase ? 'g' : 'gi');

  return textOnly.match(re)?.length ?? 0;
}

/** Find and replace toolbar across the current slide or every slide in the deck. */
export function FindReplaceBar({
  deck,
  currentSlideIndex,
  readOnly,
  onJumpToSlide,
  onUpdateDeck,
  onClose,
}: FindReplaceBarProps) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [matchCase, setMatchCase] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', onKey, true);

    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const matches = useMemo<FindMatch[]>(() => {
    if (!query) return [];

    const results: FindMatch[] = [];

    deck.slides.forEach((slide, idx) => {
      if (scope === 'current' && idx !== currentSlideIndex) return;

      const occurrences = countInSlideText(slide.html, query, matchCase);

      if (occurrences > 0) {
        results.push({ slideIndex: idx, slideId: slide.id, occurrences });
      }
    });

    return results;
  }, [currentSlideIndex, deck.slides, matchCase, query, scope]);

  const totalOccurrences = useMemo(
    () => matches.reduce((sum, item) => sum + item.occurrences, 0),
    [matches],
  );

  const navigateMatch = (delta: number) => {
    if (matches.length === 0) return;

    const next = (cursor + delta + matches.length) % matches.length;

    setCursor(next);
    onJumpToSlide(matches[next].slideIndex);
  };

  const replaceOne = () => {
    if (readOnly || !query || matches.length === 0) return;

    const target = matches[cursor % matches.length];
    const slide = deck.slides[target.slideIndex];

    if (!slide) return;

    const { html, count } = replaceInSlideText(slide.html, query, replacement, matchCase, false);

    if (count > 0) {
      onUpdateDeck({
        ...deck,
        slides: deck.slides.map((s, idx) => (idx === target.slideIndex ? { ...s, html } : s)),
      });
    }
  };

  const replaceAll = () => {
    if (readOnly || !query || matches.length === 0) return;

    let changed = false;
    const slides = deck.slides.map((slide, idx) => {
      if (scope === 'current' && idx !== currentSlideIndex) return slide;

      const { html, count } = replaceInSlideText(slide.html, query, replacement, matchCase, true);

      if (count > 0) {
        changed = true;

        return { ...slide, html };
      }

      return slide;
    });

    if (changed) onUpdateDeck({ ...deck, slides });
  };

  return (
    <div aria-label="Find and replace" className="fb-slides-findbar" role="search">
      <div className="fb-slides-findbar__row">
        <input
          aria-label="Find text"
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigateMatch(e.shiftKey ? -1 : 1);
          }}
          placeholder="Find…"
          ref={inputRef}
          type="text"
          value={query}
        />
        <span className="fb-slides-findbar__count">
          {query ? `${totalOccurrences} match${totalOccurrences === 1 ? '' : 'es'}` : ''}
        </span>
        <button
          className="fb-slide-up-1"
          aria-label="Previous match"
          disabled={matches.length === 0}
          onClick={() => navigateMatch(-1)}
          type="button"
        >
          ↑
        </button>
        <button
          className="fb-slide-up-1"
          aria-label="Next match"
          disabled={matches.length === 0}
          onClick={() => navigateMatch(1)}
          type="button"
        >
          ↓
        </button>
        <label className="fb-slides-findbar__toggle">
          <input
            checked={matchCase}
            onChange={(e) => setMatchCase(e.target.checked)}
            type="checkbox"
          />
          <span>Aa</span>
        </label>
        <select
          aria-label="Search scope"
          onChange={(e) => setScope(e.target.value as 'all' | 'current')}
          value={scope}
        >
          <option value="all">All slides</option>
          <option value="current">This slide</option>
        </select>
        <button
          className="fb-slide-up-1"
          aria-label="Close find bar"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>

      {!readOnly ? (
        <div className="fb-slides-findbar__row">
          <input
            aria-label="Replace with"
            onChange={(e) => setReplacement(e.target.value)}
            placeholder="Replace with…"
            type="text"
            value={replacement}
          />
          <button
            className="fb-slide-up-1"
            disabled={!query || matches.length === 0}
            onClick={replaceOne}
            type="button"
          >
            Replace
          </button>
          <button
            className="fb-slide-up-1"
            disabled={!query || matches.length === 0}
            onClick={replaceAll}
            type="button"
          >
            Replace all
          </button>
        </div>
      ) : null}
    </div>
  );
}
