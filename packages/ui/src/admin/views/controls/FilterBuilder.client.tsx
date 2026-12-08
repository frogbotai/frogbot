'use client';

import './FilterBuilder.css';

import {
  Button,
  ReactSelect,
  RelationshipCondition,
  SelectCondition,
  useAuth,
  useListQuery,
  useTranslation,
} from '@payloadcms/ui';
import { reduceFieldsToOptions } from '@payloadcms/ui/utilities/reduceFieldsToOptions';
import type {
  ClientField,
  RelationshipFieldClient,
  SelectFieldClient,
  UploadFieldClient,
} from 'payload';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { stableJson } from '../viewBase.js';
import {
  changeField,
  changeOperator,
  type FilterConjunction,
  type FilterKind,
  filterKind,
  type FilterRow,
  type FilterState,
  MAX_FILTERS,
  MULTI,
  needsValue,
  newRow,
  OPERATORS,
  stateWhere,
  whereState,
} from './filterRows.js';

const baseClass = 'fb-filter-builder';

const TYPING_DELAY = 300;

type FieldOption = {
  field: ClientField;
  kind: FilterKind;
  label: ReactNode;
  plainTextLabel?: string;
  value: string;
};

export type FilterBuilderProps = {
  readonly collectionSlug: string;
  /** The visible columns, in order: a new row starts on the first one that can be filtered. */
  readonly columns?: string[];
  readonly fields: ClientField[];
};

/** The filterable fields of a collection, with their filter kind. */
export function useFilterFields(collectionSlug: string, fields: ClientField[]): FieldOption[] {
  const { i18n } = useTranslation();
  const { permissions } = useAuth();
  const fieldPermissions = permissions?.collections?.[collectionSlug]?.fields;

  return useMemo(
    () =>
      reduceFieldsToOptions({ fieldPermissions, fields, i18n }).flatMap(
        ({ field, fieldPath, label, plainTextLabel }) => {
          const kind = filterKind(field.type);
          const disabled = (field.admin as { disableListFilter?: boolean } | undefined)
            ?.disableListFilter;

          return kind && !disabled
            ? [{ field, kind, label, plainTextLabel, value: fieldPath }]
            : [];
        },
      ),
    [fieldPermissions, fields, i18n],
  );
}

function ValueInput({
  field,
  kind,
  onChange,
  row,
}: {
  field: ClientField;
  kind: FilterKind;
  onChange: (value: unknown) => void;
  row: FilterRow;
}) {
  const multi = MULTI.has(row.operator);
  const placeholder = 'Choose a value';

  if (kind === 'select') {
    const options = ((field as SelectFieldClient).options ?? []).map((option) =>
      typeof option === 'string' ? { label: option, value: option } : option,
    );

    return (
      <SelectCondition
        disabled={false}
        field={field as SelectFieldClient}
        onChange={onChange}
        operator={multi ? 'in' : 'equals'}
        options={options}
        placeholder={placeholder}
        value={row.value as string}
      />
    );
  }

  if (kind === 'relationship') {
    return (
      <RelationshipCondition
        disabled={false}
        field={field as RelationshipFieldClient | UploadFieldClient}
        onChange={onChange}
        operator={multi ? 'in' : 'equals'}
        value={row.value}
      />
    );
  }

  return (
    <input
      aria-label="Value"
      className={`form-input ${baseClass}__value-input`}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      step={kind === 'number' ? 'any' : undefined}
      type={kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text'}
      value={typeof row.value === 'string' || typeof row.value === 'number' ? row.value : ''}
    />
  );
}

/**
 * FrogBot's filter panel, opened by Payload's Filters button: one row on open with the field picker
 * focused, "+ Add filter" adds one row, one and/or for all rows, operators in words, and rows
 * without a value left out of the query. It writes the list's `where` as `{ and | or: [...] }`.
 */
export function FilterBuilder({ collectionSlug, columns, fields }: FilterBuilderProps) {
  const { handleWhereChange, query } = useListQuery();
  const options = useFilterFields(collectionSlug, fields);
  const ref = useRef<HTMLDivElement>(null);
  const byPath = useMemo(() => new Map(options.map((option) => [option.value, option])), [options]);
  const kindOf = (path: string) => byPath.get(path)?.kind;
  const firstField = columns?.find((path) => byPath.has(path)) ?? options[0]?.value ?? '';

  const fresh = (): FilterState => {
    const state = whereState(query?.where, kindOf);

    return state.rows.length ? state : { ...state, rows: [newRow(firstField, kindOf(firstField))] };
  };

  const [state, setState] = useState<FilterState>(fresh);
  const queryWhere = stableJson(query?.where ?? null);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setState((current) =>
      stableJson(stateWhere(current, kindOf) ?? null) === queryWhere ? current : fresh(),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the URL's filter changes
  }, [queryWhere]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const focusField = () => {
      const input = root.querySelector<HTMLInputElement>(`.${baseClass}__field input`);

      input?.focus();

      return Boolean(input);
    };

    if (focusField()) return;

    const observer = new MutationObserver(() => {
      if (focusField()) observer.disconnect();
    });

    observer.observe(root, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, []);

  useEffect(() => () => clearTimeout(pending.current), []);

  const commit = (next: FilterState, delay = 0) => {
    setState(next);
    clearTimeout(pending.current);

    const where = stateWhere(next, kindOf);

    if (stableJson(where ?? null) === queryWhere) return;

    const send = () => void handleWhereChange?.(where ?? {});

    if (delay) pending.current = setTimeout(send, delay);
    else send();
  };

  const updateRow = (index: number, row: FilterRow, delay = 0) =>
    commit({ ...state, rows: state.rows.map((item, i) => (i === index ? row : item)) }, delay);

  const setConjunction = (conjunction: FilterConjunction) => commit({ ...state, conjunction });

  const remove = (index: number) => {
    const rows = state.rows.filter((_, i) => i !== index);

    commit({ ...state, rows: rows.length ? rows : [newRow(firstField, kindOf(firstField))] });
  };

  const add = () => {
    if (state.rows.length >= MAX_FILTERS) return;
    setState({ ...state, rows: [...state.rows, newRow(firstField, kindOf(firstField))] });
  };

  const conjunctions = [
    { label: 'and', value: 'and' },
    { label: 'or', value: 'or' },
  ];

  return (
    <div className={baseClass} id="fb-filter-builder" ref={ref}>
      {state.rows.map((row, index) => {
        const option = byPath.get(row.field);
        const kind = option?.kind;
        const operators = kind ? OPERATORS[kind] : [];
        const operator = operators.find(({ id }) => id === row.operator);

        return (
          <div className={`${baseClass}__row`} data-row={index} key={index}>
            <div className={`${baseClass}__join`}>
              {index === 0 ? (
                <span>Where</span>
              ) : index === 1 ? (
                <ReactSelect
                  aria-label="Match"
                  isClearable={false}
                  isSearchable={false}
                  onChange={(next) => {
                    const value = Array.isArray(next) ? next[0]?.value : next?.value;

                    if (value === 'and' || value === 'or') setConjunction(value);
                  }}
                  options={conjunctions}
                  value={conjunctions.find(({ value }) => value === state.conjunction)}
                />
              ) : (
                <span>{state.conjunction}</span>
              )}
            </div>
            {row.raw ? (
              <div className={`${baseClass}__raw`}>Custom filter</div>
            ) : (
              <div className={`${baseClass}__inputs`}>
                <div className={`${baseClass}__field`}>
                  <ReactSelect
                    aria-label="Field"
                    filterOption={(item, input) =>
                      String((item?.data?.plainTextLabel as string) || item.label)
                        .toLowerCase()
                        .includes(input.toLowerCase())
                    }
                    isClearable={false}
                    onChange={(next) => {
                      const value = Array.isArray(next) ? next[0]?.value : next?.value;

                      if (typeof value === 'string') {
                        updateRow(index, changeField(row, value, kindOf(value)));
                      }
                    }}
                    options={options.map(({ label, plainTextLabel, value }) => ({
                      label: label as string,
                      plainTextLabel,
                      value,
                    }))}
                    placeholder="Choose a field"
                    value={
                      option ? { label: option.label as string, value: option.value } : undefined
                    }
                  />
                </div>
                <div className={`${baseClass}__operator`}>
                  <ReactSelect
                    aria-label="Operator"
                    disabled={!kind}
                    isClearable={false}
                    isSearchable={false}
                    onChange={(next) => {
                      const value = Array.isArray(next) ? next[0]?.value : next?.value;
                      const id = operators.find((item) => item.id === value)?.id;

                      if (id) updateRow(index, changeOperator(row, id));
                    }}
                    options={operators.map(({ id, label }) => ({ label, value: id }))}
                    value={operator ? { label: operator.label, value: operator.id } : undefined}
                  />
                </div>
                {kind && option && needsValue(row.operator) ? (
                  <div className={`${baseClass}__value`}>
                    <ValueInput
                      field={option.field}
                      key={`${row.field}:${MULTI.has(row.operator)}`}
                      kind={kind}
                      onChange={(value) =>
                        updateRow(
                          index,
                          { ...row, value },
                          kind === 'text' || kind === 'number' ? TYPING_DELAY : 0,
                        )
                      }
                      row={row}
                    />
                  </div>
                ) : null}
              </div>
            )}
            <Button
              aria-label="Remove filter"
              buttonStyle="ghost"
              className={`${baseClass}__remove`}
              icon="x"
              onClick={() => remove(index)}
            />
          </div>
        );
      })}
      <div className={`${baseClass}__footer`}>
        <Button
          buttonStyle="ghost"
          className={`${baseClass}__add fb-slide-right-1`}
          disabled={state.rows.length >= MAX_FILTERS}
          icon="plus"
          iconPosition="left"
          id="fb-filter-add"
          onClick={add}
        >
          Add filter
        </Button>
        {state.rows.length >= MAX_FILTERS ? (
          <span className={`${baseClass}__limit`}>Up to {MAX_FILTERS} filters</span>
        ) : null}
      </div>
    </div>
  );
}
