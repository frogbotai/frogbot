'use client';

import './BulkSelection.css';

import {
  Button,
  ListSelection,
  MoreButton,
  Popup,
  PopupList,
  useModal,
  useSelection,
  useTranslation,
} from '@payloadcms/ui';
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Translate } from '../notify.js';

const baseClass = 'fb-bulk-selection';

const HIDDEN = 'data-fb-bulk-hidden';

type Overflow = { button: HTMLButtonElement; label: string };

function actionItems(list: HTMLElement): { button: HTMLButtonElement; item: HTMLElement }[] {
  return [...list.querySelectorAll<HTMLButtonElement>('.list-selection__button')].map((button) => {
    let item: HTMLElement = button;

    while (
      item.parentElement &&
      !item.parentElement.classList.contains('list-selection__actions')
    ) {
      item = item.parentElement;
    }

    return { button, item };
  });
}

function hideEmptyRows(list: HTMLElement) {
  for (const row of list.querySelectorAll<HTMLElement>('.list-selection__actions')) {
    const empty = [...row.children].every((child) => child.hasAttribute(HIDDEN));

    if (!empty) continue;

    row.setAttribute(HIDDEN, '');
    row.previousElementSibling?.setAttribute(HIDDEN, '');
  }
}

function fit(root: HTMLElement, list: HTMLElement, clear: HTMLElement): Overflow[] {
  for (const el of root.querySelectorAll(`[${HIDDEN}]`)) el.removeAttribute(HIDDEN);

  const gap = parseFloat(getComputedStyle(root).columnGap) || 0;
  const room = root.clientWidth - clear.offsetWidth - gap;

  if (list.scrollWidth <= room) return [];

  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const roomWithMenu = room - 2 * rem - gap;
  const items = actionItems(list);
  const hidden: Overflow[] = [];

  for (let index = items.length - 1; index >= 0; index -= 1) {
    const { button, item } = items[index];

    item.setAttribute(HIDDEN, '');
    hidden.unshift({ button, label: button.textContent?.trim() ?? '' });
    hideEmptyRows(list);

    if (list.scrollWidth <= roomWithMenu) break;
  }

  return hidden;
}

export type BulkSelectionProps = ComponentProps<typeof ListSelection>;

/**
 * Payload's count and bulk actions as one toolbar in place of the list's toolbar row. Actions
 * that don't fit go into a `More actions` menu, `Clear selection` ends the bar, and Esc clears
 * the selection.
 */
export function BulkSelection(props: BulkSelectionProps) {
  const { count, toggleAll } = useSelection();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const rootRef = useRef<HTMLDivElement>(null);
  const { oneModalIsOpen } = useModal();
  const modalOpen = useRef(oneModalIsOpen);
  const [overflow, setOverflow] = useState<Overflow[]>([]);
  const selected = count > 0;

  modalOpen.current = oneModalIsOpen;

  useLayoutEffect(() => {
    const root = rootRef.current;

    if (!selected || !root) return;

    const refit = () => {
      const list = root.querySelector<HTMLElement>('.list-selection');
      const clear = root.querySelector<HTMLElement>(`.${baseClass}__clear`);

      if (!list || !clear) return;

      const next = fit(root, list, clear);

      setOverflow((previous) =>
        previous.length === next.length &&
        previous.every((entry, index) => entry.button === next[index]?.button)
          ? previous
          : next,
      );
    };

    refit();

    const observer = new ResizeObserver(refit);
    const mutations = new MutationObserver(refit);

    observer.observe(root);

    mutations.observe(root.querySelector('.list-selection') ?? root, {
      characterData: true,
      childList: true,
      subtree: true,
    });

    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [count, selected]);

  useEffect(() => {
    if (!selected) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;

      const target = event.target instanceof HTMLElement ? event.target : null;

      if (target?.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]')) {
        return;
      }

      if (modalOpen.current || document.querySelector('.popup__content')) return;

      toggleAll();
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selected, toggleAll]);

  if (!selected) return null;

  return (
    <div
      aria-label={t('frogbot:selectionCount', { count })}
      className={baseClass}
      ref={rootRef}
      role="toolbar"
    >
      <ListSelection {...props} />
      <div className={`${baseClass}__end`}>
        {overflow.length ? (
          <Popup
            button={<MoreButton aria-label={t('frogbot:moreActions')} />}
            buttonType="custom"
            className={`${baseClass}__more`}
            horizontalAlign="right"
            id="bulk-more-actions"
            popupType="menu"
            render={({ close }) => (
              <PopupList.ButtonGroup>
                {overflow.map(({ button, label }) => (
                  <PopupList.Button
                    key={label}
                    onClick={() => {
                      close();
                      button.click();
                    }}
                  >
                    {label}
                  </PopupList.Button>
                ))}
              </PopupList.ButtonGroup>
            )}
            verticalAlign="bottom"
          />
        ) : null}
        <Button
          buttonStyle="ghost"
          className={`list-selection__button ${baseClass}__clear`}
          onClick={() => toggleAll()}
        >
          {t('frogbot:clearSelection')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Says the selected count to screen readers each time it changes, as Airtable's grid does
 * (`_readRowSelectionCountAloud`). Stays mounted, so the first selection is heard too.
 */
export function SelectionAnnouncer() {
  const { count } = useSelection();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const previous = useRef(count);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (previous.current === count) return;

    previous.current = count;
    setMessage(t('frogbot:selectionCount', { count }));
  }, [count, t]);

  return (
    <span aria-live="polite" className="fb-view-state__live">
      {message}
    </span>
  );
}
