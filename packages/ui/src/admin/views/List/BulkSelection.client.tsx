'use client';

import './BulkSelection.css';

import {
  Button,
  MoreButton,
  Popup,
  PopupList,
  useModal,
  useSelection,
  useTranslation,
} from '@payloadcms/ui';
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { deleteIcon } from '../../../icons/icons/DeleteIcon.js';
import { goBackwardIcon } from '../../../icons/icons/GoBackwardIcon.js';
import { pencilEditIcon } from '../../../icons/icons/PencilEditIcon.js';
import { webIcon } from '../../../icons/icons/WebIcon.js';
import XIcon from '../../../icons/icons/XIcon.js';
import { iconMask } from '../controls/toolbarState.js';
import type { Translate } from '../notify.js';
import { ListSelection } from './selection/ListSelection.client.js';

const baseClass = 'fb-bulk-selection';

const HIDDEN = 'data-fb-bulk-hidden';

type Overflow = { button: HTMLButtonElement; label: string };

type Action = 'delete' | 'edit' | 'publish' | 'restore' | 'select-all' | 'unpublish';

const icons: Partial<Record<Action, string>> = {
  delete: iconMask(deleteIcon),
  edit: iconMask(pencilEditIcon, '0 0 24 24'),
  publish: iconMask(webIcon, '0 0 24 24'),
  restore: iconMask(goBackwardIcon, '0 0 24 24'),
  unpublish: iconMask(goBackwardIcon, '0 0 24 24'),
};

const PHONE_ACTIONS = new Set<Action | undefined>(['delete', 'edit']);

function tagActions(list: HTMLElement, t: Translate) {
  const byLabel: Record<string, Action> = {
    [t('general:restore')]: 'restore',
    [t('version:publish')]: 'publish',
    [t('version:unpublish')]: 'unpublish',
  };

  for (const button of list.querySelectorAll<HTMLButtonElement>('.list-selection__button')) {
    const action: Action | undefined =
      button.id === 'select-all-across-pages'
        ? 'select-all'
        : button.classList.contains('delete-documents__toggle')
          ? 'delete'
          : button.closest('.edit-many')
            ? 'edit'
            : byLabel[button.getAttribute('aria-label') ?? ''];

    if (!action || button.dataset.fbAction === action) continue;

    button.dataset.fbAction = action;

    const icon = icons[action];

    if (icon) button.style.setProperty('--fb-tool-icon', icon);
  }
}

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

const overflowEntry = (button: HTMLButtonElement): Overflow => ({
  button,
  label: button.textContent?.trim() ?? '',
});

function fit(root: HTMLElement, list: HTMLElement, clear: HTMLElement, phone: boolean): Overflow[] {
  for (const el of root.querySelectorAll(`[${HIDDEN}]`)) el.removeAttribute(HIDDEN);

  const items = actionItems(list);
  const hidden: Overflow[] = [];

  if (phone) {
    for (const { button, item } of items) {
      if (PHONE_ACTIONS.has(button.dataset.fbAction as Action | undefined)) continue;

      item.setAttribute(HIDDEN, '');
      hidden.push(overflowEntry(button));
    }

    hideEmptyRows(list);
  }

  const gap = parseFloat(getComputedStyle(root).columnGap) || 0;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const menu = 2 * rem + gap;
  const room = root.clientWidth - clear.offsetWidth - gap - (hidden.length ? menu : 0);

  if (list.scrollWidth <= room) return hidden;

  const roomWithMenu = hidden.length ? room : room - menu;
  const visible = items.filter(({ item }) => !item.hasAttribute(HIDDEN));
  const extra: Overflow[] = [];

  for (let index = visible.length - 1; index >= 0; index -= 1) {
    const { button, item } = visible[index];

    item.setAttribute(HIDDEN, '');
    extra.unshift(overflowEntry(button));
    hideEmptyRows(list);

    if (list.scrollWidth <= roomWithMenu) break;
  }

  return [...hidden, ...extra];
}

export type BulkSelectionProps = ComponentProps<typeof ListSelection>;

/**
 * Payload's count and bulk actions as one toolbar in place of the list's toolbar row. On desktop
 * each action shows its icon and its word; on a phone only Edit and Delete stay, as icons, and
 * the rest go into a `More actions` menu, as do actions that don't fit. `Clear selection` ends
 * the bar, and Esc clears the selection.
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

    const phone = Boolean(root.closest('.fb-phone-tools'));

    root.toggleAttribute('data-phone', phone);

    const refit = () => {
      const list = root.querySelector<HTMLElement>('.list-selection');
      const clear = root.querySelector<HTMLElement>(`.${baseClass}__clear`);

      if (!list || !clear) return;

      tagActions(list, t);

      const next = fit(root, list, clear, phone);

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
  }, [count, selected, t]);

  useEffect(() => {
    if (!selected) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;

      const target = event.target instanceof HTMLElement ? event.target : null;

      if (target?.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]')) {
        return;
      }

      const layer = document.querySelectorAll('.popup__content, [role="dialog"], dialog[open]');

      if (modalOpen.current || [...layer].some((element) => element.checkVisibility())) return;

      toggleAll();
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => window.removeEventListener('keydown', onKeyDown, true);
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
          aria-label={t('frogbot:clearSelection')}
          buttonStyle="ghost"
          className={`list-selection__button ${baseClass}__clear`}
          onClick={() => toggleAll()}
        >
          <XIcon aria-hidden className={`${baseClass}__clear-icon`} size={16} />
          <span className={`${baseClass}__clear-label`}>{t('frogbot:clearSelection')}</span>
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
