'use client';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { useEffect, useState } from 'react';

import type { InlineAddPicker } from '../../../board/InlineAddCard.js';
import { resolveFieldAtPath } from '../fieldPath.js';

type Option = { label: string; value: string };

const PICK_LIMIT = 100;

function fieldLabel(field: ClientField, path: string, i18n: Parameters<typeof getTranslation>[1]) {
  const label = getTranslation(('label' in field ? field.label : undefined) || path, i18n);

  return typeof label === 'string' ? label : path;
}

function useRelatedOptions(relationTo: string | undefined): Option[] {
  const { config, getEntityConfig } = useConfig();
  const [options, setOptions] = useState<Option[]>([]);
  const useAsTitle = relationTo
    ? getEntityConfig({ collectionSlug: relationTo })?.admin?.useAsTitle || 'id'
    : 'id';

  useEffect(() => {
    if (!relationTo) return;

    let current = true;
    const params = new URLSearchParams({
      depth: '0',
      limit: String(PICK_LIMIT),
      [`select[${useAsTitle}]`]: 'true',
      sort: useAsTitle,
    });

    void fetch(`${config.routes.api}/${relationTo}?${params}`, { credentials: 'include' })
      .then((response) => (response.ok ? response.json() : { docs: [] }))
      .then((result: { docs?: Record<string, unknown>[] }) => {
        if (!current) return;

        setOptions(
          (result.docs ?? []).map((doc) => ({
            label: String(doc[useAsTitle] ?? doc.id),
            value: String(doc.id),
          })),
        );
      })
      .catch(() => undefined);

    return () => {
      current = false;
    };
  }, [config.routes.api, relationTo, useAsTitle]);

  return options;
}

function Picker({
  field,
  label,
  onChange,
  value,
}: {
  field: ClientField;
  label: string;
  onChange: (value: unknown) => void;
  value: unknown;
}) {
  const { i18n } = useTranslation();
  const related = useRelatedOptions(
    field.type === 'relationship' && typeof field.relationTo === 'string'
      ? field.relationTo
      : undefined,
  );

  const text = value === undefined || value === null ? '' : String(value);

  if (field.type === 'select' || field.type === 'radio' || field.type === 'relationship') {
    const options: Option[] =
      field.type === 'relationship'
        ? related
        : field.options.map((option) =>
            typeof option === 'string'
              ? { label: option, value: option }
              : {
                  label: String(getTranslation(option.label, i18n) ?? option.value),
                  value: option.value,
                },
          );

    return (
      <select
        aria-label={label}
        className="frog-board__picker-input"
        onChange={(event) => {
          const chosen = event.target.value;
          const id = Number(chosen);

          onChange(
            !chosen
              ? undefined
              : field.type === 'relationship' && String(id) === chosen
                ? id
                : chosen,
          );
        }}
        value={text}
      >
        <option value="">Choose</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  const type = field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text';

  return (
    <input
      aria-label={label}
      className="frog-board__picker-input"
      onChange={(event) => {
        const next = event.target.value;

        if (!next) onChange(undefined);
        else if (type === 'number') onChange(Number(next));
        else if (type === 'date') onChange(new Date(`${next}T12:00:00.000Z`).toISOString());
        else onChange(next);
      }}
      placeholder="Add"
      type={type}
      value={type === 'date' ? text.slice(0, 10) : text}
    />
  );
}

/**
 * A compact picker for each required field the inline card still needs: "Project: Choose ▾".
 * Selects, radios and single relationships pick from a list; dates, numbers and text type in.
 */
export function buildInlinePickers({
  fields,
  i18n,
  onChange,
  paths,
  values,
}: {
  fields: ClientField[];
  i18n: Parameters<typeof getTranslation>[1];
  onChange: (path: string, value: unknown) => void;
  paths: string[];
  values: Record<string, unknown>;
}): InlineAddPicker[] {
  return paths.flatMap((path) => {
    const field = resolveFieldAtPath(fields, path)?.field;

    if (!field) return [];

    const label = fieldLabel(field, path, i18n);
    const value = values[path];
    const choose = ['select', 'radio', 'relationship'].includes(field.type);

    return [
      {
        error: `${choose ? 'Choose' : 'Add'} ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label.toLowerCase()}`,
        input: (
          <Picker
            field={field}
            label={label}
            onChange={(next) => onChange(path, next)}
            value={value}
          />
        ),
        label,
        path,
        set: value !== undefined && value !== null && value !== '',
      },
    ];
  });
}
