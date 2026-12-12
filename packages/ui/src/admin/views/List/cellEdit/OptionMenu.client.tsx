'use client';

import type { OptionColor } from '@frogbotai/protocol';
import { getTranslation } from '@payloadcms/translations';
import { useConfig, useField, useTranslation } from '@payloadcms/ui';
import { avatarSelect } from 'frogbot/fields';
import type { ClientField } from 'payload';
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from 'react';

import { OptionPill } from '../../../../components/option-pill.js';
import type { AvatarUser } from '../../../../components/resolve-user-avatar.js';
import { UserAvatar } from '../../../../components/user-avatar.js';
import { getOptionColor } from '../../../fields/optionColor.js';
import { useUserAvatar } from '../../../utilities/useUserAvatar.js';
import { CellPopover } from './CellPopover.client.js';

/** How a cell menu ends: saved where it is, or saved and moved to the next or previous cell. */
export type CellMenuDone = 'next' | 'prev' | 'saved';

type Choice = {
  color?: OptionColor;
  label: string;
  user?: AvatarUser & { name?: string };
  value: null | number | string;
};

type OptionField = ClientField & {
  hasMany?: boolean;
  options?: Array<string | { label: unknown; value: string }>;
  relationTo?: string | string[];
  required?: boolean;
};

/** Whether a field edits in a cell through `OptionMenu`: select, radio or a single relationship. */
export function isOptionField(field: ClientField): boolean {
  const { hasMany, relationTo, type } = field as OptionField;

  if (type === 'select') return !hasMany;
  if (type === 'radio') return true;

  return type === 'relationship' && !hasMany && typeof relationTo === 'string';
}

function useChoices(field: OptionField, query: string): Choice[] {
  const { config, getEntityConfig } = useConfig();
  const { i18n } = useTranslation();
  const relationTo = typeof field.relationTo === 'string' ? field.relationTo : undefined;
  const isUser = relationTo !== undefined && relationTo === config.admin.user;
  const related = relationTo ? getEntityConfig({ collectionSlug: relationTo }) : undefined;
  const titleField = relationTo ? (related?.admin?.useAsTitle ?? 'id') : undefined;
  const avatarFields = isUser ? avatarSelect(related?.fields).join(',') : '';

  const [choices, setChoices] = useState<Choice[]>([]);

  useEffect(() => {
    if (!relationTo || !titleField) return;

    const controller = new AbortController();
    const params = new URLSearchParams({ depth: '0', limit: '50', sort: titleField });

    params.set(`select[${titleField}]`, 'true');
    if (isUser) params.set('select[email]', 'true');

    for (const name of avatarFields ? avatarFields.split(',') : []) {
      params.set(`select[${name}]`, 'true');
    }

    if (query) params.set(`where[${titleField}][like]`, query);

    void fetch(`${config.routes.api}/${relationTo}?${params}`, {
      credentials: 'include',
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : { docs: [] }))
      .then(({ docs }: { docs: Array<Record<string, unknown>> }) =>
        setChoices(
          docs.map((doc) => {
            const label = String(doc[titleField] ?? doc.id);

            return {
              label,
              user: isUser
                ? { ...doc, name: titleField === 'email' ? undefined : label }
                : undefined,
              value: doc.id as number | string,
            };
          }),
        ),
      )
      .catch(() => undefined);

    return () => controller.abort();
  }, [config.routes.api, isUser, avatarFields, query, relationTo, titleField]);

  if (relationTo) return choices;

  const needle = query.trim().toLowerCase();

  return (field.options ?? [])
    .map((option) => {
      const value = typeof option === 'string' ? option : option.value;
      const label =
        typeof option === 'string'
          ? option
          : getTranslation(option.label as Record<string, string> | string, i18n) || value;

      return { color: getOptionColor({ field, value }), label, value };
    })
    .filter(({ label }) => !needle || label.toLowerCase().includes(needle));
}

function ChoiceLabel({ choice }: { choice: Choice }) {
  const picture = useUserAvatar();

  if (choice.value === null) return <span className="fb-cell-menu__muted">{choice.label}</span>;
  if (choice.color) return <OptionPill color={choice.color}>{choice.label}</OptionPill>;

  if (choice.user) {
    return (
      <span className="fb-cell-menu__label fb-cell-menu__user">
        <UserAvatar {...picture(choice.user)} name={choice.user.name} size={20} />
        {choice.label}
      </span>
    );
  }

  return <span className="fb-cell-menu__label">{choice.label}</span>;
}

/**
 * The menu a select, radio or single relationship cell edits with: the cell keeps its pill and a
 * focus ring, and a list opens below it (above when the cell sits low) with each option as the
 * pill the cell shows and a check on the current one. It opens on the current value, so Enter keeps it. Typing filters; ↑ and ↓ move; Enter picks;
 * Tab picks and moves on; Esc leaves the value alone. "No value" comes last when the field isn't
 * required.
 */
export function OptionMenu({
  cell,
  field,
  initialQuery,
  onDismiss,
  onPick,
  path,
  settling,
}: {
  cell: HTMLElement | null;
  field: ClientField;
  /** Text typed on the cell to start the edit, which seeds the menu's filter. */
  initialQuery?: string;
  /** Closes the menu on a click outside or Esc, where no cell editor does it. */
  onDismiss?: () => void;
  /** Called with how the menu ended and the option picked, as its label shows it. */
  onPick: (done: CellMenuDone, choice: { label: string; value: null | number | string }) => void;
  path: string;
  settling: boolean;
}) {
  const optionField = field as OptionField;
  const { i18n } = useTranslation();
  const { setValue, value } = useField<unknown>({ path });
  const [query, setQuery] = useState(initialQuery ?? '');
  const [moved, setMoved] = useState<number>();
  const [picked, setPicked] = useState<Choice>();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();
  const found = useChoices(optionField, query);
  const choices: Choice[] = [
    ...found,
    ...(optionField.required || query.trim() ? [] : [{ label: 'No value', value: null }]),
  ];

  const current = value === undefined || value === '' ? null : value;
  const active =
    moved ??
    Math.max(
      choices.findIndex((choice) => choice.value === current),
      0,
    );

  const focusInput = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      if (node && !settling) node.focus();
    },
    [settling],
  );

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => setMoved(undefined), [query]);

  const pick = (choice: Choice | undefined, done: CellMenuDone) => {
    if (!choice) return;

    setPicked(choice);
    if (choice.value !== current) setValue(choice.value);
    onPick(done, { label: choice.label, value: choice.value });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;

    if (step) {
      event.preventDefault();
      setMoved((active + step + choices.length) % Math.max(choices.length, 1));

      return;
    }

    if (event.key !== 'Enter' && event.key !== 'Tab') return;

    event.preventDefault();
    event.stopPropagation();
    pick(choices[active], event.key === 'Enter' ? 'saved' : event.shiftKey ? 'prev' : 'next');
  };

  if (settling) {
    return picked ? (
      <span className="fb-cell-menu__value">
        <ChoiceLabel choice={picked} />
      </span>
    ) : null;
  }

  return cell ? (
    <CellPopover
      cell={cell}
      className="fb-cell-menu fb-option-menu"
      flipBelow={240}
      onDismiss={onDismiss}
    >
      <input
        aria-activedescendant={choices[active] ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded
        aria-label={`Filter ${getTranslation((field as { label?: string }).label ?? path, i18n)}`}
        className="fb-cell-menu__filter"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Find an option"
        ref={focusInput}
        role="combobox"
        value={query}
      />
      <div className="fb-cell-menu__list" id={listId} role="listbox">
        {choices.map((choice, index) => (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- The filter field drives the list from the keyboard through aria-activedescendant.
          <div
            aria-selected={choice.value === current}
            className="fb-cell-menu__option"
            data-active={index === active ? '' : undefined}
            id={`${listId}-${index}`}
            key={String(choice.value)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(choice, 'saved')}
            onMouseEnter={() => setMoved(index)}
            role="option"
            tabIndex={-1}
          >
            <ChoiceLabel choice={choice} />
            {choice.value === current ? <span aria-hidden className="fb-cell-menu__check" /> : null}
          </div>
        ))}
        {choices.length === 0 ? <div className="fb-cell-menu__muted">No matches</div> : null}
      </div>
    </CellPopover>
  ) : null;
}
