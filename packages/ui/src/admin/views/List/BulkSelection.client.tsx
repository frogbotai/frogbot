'use client';

import './BulkSelection.css';

import { Button, Popup, PopupList, useModal, useSelection, useTranslation } from '@payloadcms/ui';
import {
  type ComponentProps,
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { checkmarkCircleIcon } from '../../../icons/icons/CheckmarkCircleIcon.js';
import { deleteIcon } from '../../../icons/icons/DeleteIcon.js';
import { goBackwardIcon } from '../../../icons/icons/GoBackwardIcon.js';
import MoreHorizontalIcon from '../../../icons/icons/MoreHorizontalIcon.js';
import { pencilEditIcon } from '../../../icons/icons/PencilEditIcon.js';
import { unavailableIcon } from '../../../icons/icons/UnavailableIcon.js';
import XIcon from '../../../icons/icons/XIcon.js';
import type { IconNode } from '../../../icons/types.js';
import { iconMask } from '../controls/toolbarState.js';
import type { Translate } from '../notify.js';
import { ListSelection } from './selection/ListSelection.client.js';

const baseClass = 'fb-bulk-selection';

const HIDDEN = 'data-fb-bulk-hidden';

type Overflow = { action?: Action; button: HTMLButtonElement; label: string };

type Action = 'delete' | 'edit' | 'publish' | 'restore' | 'select-all' | 'unpublish';

const selectAllIcon: IconNode = [
  ['rect', { height: '18', rx: '3', width: '18', x: '3', y: '3' }],
  ['path', { d: 'm8 12 3 3 5-6' }],
];

const icons: Partial<Record<Action, string>> = {
  delete: iconMask(deleteIcon),
  edit: iconMask(pencilEditIcon, '0 0 24 24'),
  publish: iconMask(checkmarkCircleIcon, '0 0 24 24'),
  restore: iconMask(goBackwardIcon, '0 0 24 24'),
  'select-all': iconMask(selectAllIcon, '0 0 24 24'),
  unpublish: iconMask(unavailableIcon, '0 0 24 24'),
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
  action: button.dataset.fbAction as Action | undefined,
  button,
  label: button.textContent?.trim() ?? '',
});

function fit(
  root: HTMLElement,
  list: HTMLElement,
  { fixed, menu, phone }: { fixed: number; menu: number; phone: boolean },
): Overflow[] {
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

  const room = root.clientWidth - fixed - (hidden.length ? menu : 0);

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
 * Payload's count and bulk actions as one toolbar in place of the list's toolbar row, after a
 * `Clear selection` ✕. On desktop each action shows its icon and its word, and an `Esc` hint ends
 * the bar; on a phone only Edit and Delete stay, as icons, and the rest go into a `More actions`
 * menu, as do actions that don't fit. Esc clears the selection.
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
      const hint = root.querySelector<HTMLElement>(`.${baseClass}__hint`);
      const more = root.querySelector<HTMLElement>(`.${baseClass}__more`);

      if (!list || !clear) return;

      tagActions(list, t);

      const gap = parseFloat(getComputedStyle(root).columnGap) || 0;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const next = fit(root, list, {
        fixed: clear.offsetWidth + gap + (hint?.offsetWidth ? hint.offsetWidth + gap : 0),
        menu: (more ? more.offsetWidth : (phone ? 7 : 2) * rem) + gap,
        phone,
      });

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

    const end = root.querySelector(`.${baseClass}__end`);

    if (end) observer.observe(end);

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
      <Button
        aria-label={t('frogbot:clearSelection')}
        buttonStyle="ghost"
        className={`list-selection__button ${baseClass}__clear`}
        onClick={() => toggleAll()}
        tooltip={t('frogbot:clearSelection')}
      >
        <XIcon aria-hidden size={16} />
      </Button>
      <ListSelection {...props} />
      <div className={`${baseClass}__end`}>
        {overflow.length ? (
          <Popup
            button={
              <span className={`${baseClass}__more-button`}>
                <MoreHorizontalIcon aria-hidden size={16} />
                <span className={`${baseClass}__more-label`}>{t('frogbot:moreActions')}</span>
              </span>
            }
            buttonAriaLabel={t('frogbot:moreActions')}
            buttonType="default"
            className={`${baseClass}__more`}
            horizontalAlign="right"
            id="bulk-more-actions"
            popupType="menu"
            render={({ close }) => (
              <PopupList.ButtonGroup>
                <div aria-hidden className={`${baseClass}__menu-heading`}>
                  {t('frogbot:moreActions')}
                </div>
                {overflow.map(({ action, button, label }) => (
                  <PopupList.Button
                    className={`${baseClass}__menu-item`}
                    key={label}
                    onClick={() => {
                      close();
                      button.click();
                    }}
                  >
                    {action && icons[action] ? (
                      <span
                        aria-hidden
                        className={`${baseClass}__menu-icon`}
                        style={{ '--fb-tool-icon': icons[action] } as CSSProperties}
                      />
                    ) : null}
                    {label}
                  </PopupList.Button>
                ))}
              </PopupList.ButtonGroup>
            )}
            verticalAlign="bottom"
          />
        ) : null}
        <kbd aria-hidden className={`${baseClass}__hint`} title={t('frogbot:escClearsSelection')}>
          Esc
        </kbd>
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
