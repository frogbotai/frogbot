'use client';

import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

import {
  type ElementPath,
  patchElementInnerHtml,
  patchElementStyles,
  resolveElementByPath,
} from '../html-patch.js';
import type { SlideRecord } from '../schema.js';
import { TEXT_TAGS } from './canvas-geometry.js';

/** Keep live text in the DOM until focus leaves the editing surface, then commit one undoable change. */
export function useInlineEdit(
  root: RefObject<HTMLDivElement | null>,
  slide: SlideRecord,
  onChangeHtml?: (html: string) => void,
) {
  const [editingPath, setEditingPath] = useState<ElementPath | null>(null);
  const initial = useRef('');
  const fontSize = useRef<string | undefined>(undefined);

  useEffect(() => {
    setEditingPath(null);
  }, [slide.id]);

  const startInlineEdit = (el: HTMLElement, path: ElementPath) => {
    if (!onChangeHtml || el.closest('[data-locked]') || el.querySelector('[data-locked]')) return;
    if (!TEXT_TAGS.has(el.tagName.toLowerCase()) && !el.hasAttribute('data-text')) return;
    if (el.isContentEditable) return;

    initial.current = el.innerHTML;
    fontSize.current = undefined;
    el.setAttribute('contenteditable', 'true');
    el.focus();
    setEditingPath(path);
  };

  const commitInlineEdit = useCallback(() => {
    if (!editingPath || !onChangeHtml) return;

    const section = root.current?.querySelector('section');
    const el = section && resolveElementByPath(section, editingPath);

    if (!el?.hasAttribute('contenteditable')) return;

    const text = el.innerHTML;
    const html =
      text === initial.current ? slide.html : patchElementInnerHtml(slide.html, editingPath, text);

    const next = fontSize.current
      ? patchElementStyles(html, editingPath, { fontSize: fontSize.current })
      : html;

    el.removeAttribute('contenteditable');
    setEditingPath(null);
    if (next !== slide.html) onChangeHtml(next);
  }, [editingPath, onChangeHtml, root, slide.html]);

  useEffect(() => {
    if (!editingPath) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        commitInlineEdit();
      } else if (
        event.key === 'F5' ||
        ((event.metaKey || event.ctrlKey) && event.key === 'Enter')
      ) {
        commitInlineEdit();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [commitInlineEdit, editingPath]);

  const bumpInlineFontSize = (delta: number) => {
    const section = root.current?.querySelector('section');
    const el = section && editingPath && resolveElementByPath(section, editingPath);

    if (!el) return;

    const current = Number.parseFloat(window.getComputedStyle(el).fontSize) || 32;
    fontSize.current = `${Math.max(12, Math.min(240, Math.round(current + delta)))}px`;
    el.style.fontSize = fontSize.current;
  };

  return { editingPath, startInlineEdit, commitInlineEdit, bumpInlineFontSize };
}
