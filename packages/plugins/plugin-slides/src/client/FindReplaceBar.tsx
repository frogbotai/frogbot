'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { sanitizeSlideHtml } from '../sanitizer.js';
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

function editableText(html: string) {
  if (typeof document === 'undefined') return null;

  const template = document.createElement('template');
  template.innerHTML = html;
  const section = template.content.querySelector('section');
  if (!section) return null;

  const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('aside, style, script, x-embed, [data-locked]')) continue;
    if (node.nodeValue?.trim()) nodes.push(node as Text);
  }

  return { section, nodes };
}

function replaceInSlideText(html: string, pattern: RegExp, replacement: string): string {
  const parsed = editableText(html);
  if (!parsed) return html;

  let changed = false;

  for (const node of parsed.nodes) {
    const next = node.data.replace(pattern, () => replacement);
    if (next === node.data) continue;
    node.data = next;
    changed = true;
    if (!pattern.global) break;
  }

  return changed ? parsed.section.outerHTML : html;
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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !(event.target instanceof Element && event.target.closest('[role="dialog"]'))
      ) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', onKey, true);

    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const slideText = useMemo(
    () =>
      deck.slides.map((slide) => {
        if (sanitizeSlideHtml(slide.html, slide.id).held) return [];

        return editableText(slide.html)?.nodes.map((node) => node.data) ?? [];
      }),
    [deck.slides],
  );

  const matches = useMemo<FindMatch[]>(() => {
    if (!query) return [];

    const pattern = new RegExp(escapeRegExp(query), matchCase ? 'g' : 'gi');
    const results: FindMatch[] = [];

    slideText.forEach((nodes, slideIndex) => {
      if (scope === 'current' && slideIndex !== currentSlideIndex) return;
      const occurrences = nodes.reduce(
        (sum, value) => sum + (value.match(pattern)?.length ?? 0),
        0,
      );

      if (occurrences > 0) {
        results.push({ slideIndex, slideId: deck.slides[slideIndex].id, occurrences });
      }
    });

    return results;
  }, [currentSlideIndex, deck.slides, matchCase, query, scope, slideText]);

  const totalOccurrences = matches.reduce((sum, item) => sum + item.occurrences, 0);

  const canNavigate = matches.some((item) => item.slideIndex !== currentSlideIndex);

  const navigateMatch = (delta: number) => {
    if (matches.length === 0) return;
    const next =
      delta > 0
        ? (matches.find((item) => item.slideIndex > currentSlideIndex) ?? matches[0])
        : ([...matches].reverse().find((item) => item.slideIndex < currentSlideIndex) ??
          matches[matches.length - 1]);

    onJumpToSlide(next.slideIndex);
  };

  const replaceMatches = (all: boolean) => {
    if (readOnly || !query || matches.length === 0) return;

    const target = matches.find((item) => item.slideIndex >= currentSlideIndex) ?? matches[0];
    const indices = new Set((all ? matches : [target]).map((item) => item.slideIndex));
    const pattern = new RegExp(escapeRegExp(query), (all ? 'g' : '') + (matchCase ? '' : 'i'));
    const slides = deck.slides.map((slide, idx) => {
      if (!indices.has(idx)) return slide;
      const html = replaceInSlideText(slide.html, pattern, replacement);

      return html === slide.html ? slide : { ...slide, html };
    });

    if (!all && target.slideIndex !== currentSlideIndex) onJumpToSlide(target.slideIndex);
    if (slides.some((slide, idx) => slide !== deck.slides[idx])) onUpdateDeck({ ...deck, slides });
  };

  return (
    <div aria-label="Find and replace" className="fb-slides-findbar" role="search">
      <div className="fb-slides-findbar__row">
        <input
          aria-label="Find text"
          onChange={(e) => setQuery(e.target.value)}
          title="Search slide text, excluding locked elements and speaker notes"
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigateMatch(e.shiftKey ? -1 : 1);
          }}
          placeholder="Find…"
          ref={inputRef}
          type="text"
          value={query}
        />
        <span className="fb-slides-findbar__count" role="status">
          {query ? `${totalOccurrences} match${totalOccurrences === 1 ? '' : 'es'}` : ''}
        </span>
        <button
          className="fb-slide-up-1"
          aria-label="Previous matching slide"
          disabled={!canNavigate}
          onClick={() => navigateMatch(-1)}
          type="button"
        >
          ↑
        </button>
        <button
          className="fb-slide-up-1"
          aria-label="Next matching slide"
          disabled={!canNavigate}
          onClick={() => navigateMatch(1)}
          type="button"
        >
          ↓
        </button>
        <label className="fb-slides-findbar__toggle">
          <input
            aria-label="Match case"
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
            onClick={() => replaceMatches(false)}
            type="button"
          >
            Replace
          </button>
          <button
            className="fb-slide-up-1"
            disabled={!query || matches.length === 0}
            onClick={() => replaceMatches(true)}
            type="button"
          >
            Replace all
          </button>
        </div>
      ) : null}
    </div>
  );
}
