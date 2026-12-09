'use client';

import { useConfig, useTranslation } from '@payloadcms/ui';
import type { SummaryOperation } from 'frogbot';
import type { ClientField } from 'payload';
import { type RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useTableSlot } from '../tableSlot.js';
import {
  formatSummary,
  getOwn,
  getSummaryLabel,
  readSubtotals,
  SUBTOTAL_GROUP_CAP,
  type SummaryColumn,
  type SummaryRequest,
} from './summary.js';
import { useAggregateGroups } from './useListSummary.js';

type Section = { heading: HTMLElement | null; key: string; table: HTMLTableElement | null };

function readSections(container: HTMLElement): Section[] {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-group-id]'), (section) => ({
    heading: section.querySelector<HTMLElement>('.fb-list-group__heading'),
    key: section.dataset.groupId ?? '',
    table: section.querySelector<HTMLTableElement>('.table:not(.table--drag-preview) table'),
  }));
}

function sameSections(a: Section[], b: Section[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (section, index) =>
        section.key === b[index]?.key &&
        section.table === b[index]?.table &&
        section.heading === b[index]?.heading,
    )
  );
}

function useSections(containerRef: RefObject<HTMLElement | null>): Section[] {
  const [sections, setSections] = useState<Section[]>([]);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    const update = () =>
      setSections((current) => {
        const next = readSections(container);

        return sameSections(current, next) ? current : next;
      });

    update();

    const observer = new MutationObserver(update);

    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [containerRef]);

  return sections;
}

type Format = (path: string, value: unknown) => string;

/**
 * Each group's totals under its rows, from one aggregate request grouped by the list's group
 * field, with the footer's operation per column: a muted "Subtotal" row in an expanded group's
 * table, and the first total beside a collapsed group's count. Past 50 groups each cell reads "—".
 */
export function GroupSubtotals({
  accessors,
  body,
  collectionSlug,
  columns,
  containerRef,
  fields,
  groupBy,
  summary,
}: {
  accessors: string[];
  /** The footer's aggregate body; the subtotals send it again grouped. */
  body: SummaryRequest | undefined;
  collectionSlug: string;
  columns: Record<string, SummaryColumn>;
  containerRef: RefObject<HTMLElement | null>;
  fields: Map<string, ClientField | undefined>;
  groupBy: string;
  summary: Record<string, SummaryOperation>;
}) {
  const { config } = useConfig();
  const { i18n } = useTranslation();
  const sections = useSections(containerRef);
  const rows = useAggregateGroups({
    api: config.routes.api,
    body: body && { ...body, groupBy, limit: SUBTOTAL_GROUP_CAP + 1 },
    collectionSlug,
  });

  const subtotals = readSubtotals(rows, groupBy);

  if (!subtotals) return null;

  const format: Format = (path, value) => {
    const column = getOwn(columns, path);
    const operation = getOwn(summary, path);

    if (!column || !operation) return '';
    if (subtotals.tooMany) return '—';

    return (
      formatSummary({
        dateFormat: config.admin.dateFormat,
        field: fields.get(path),
        i18n,
        kind: column.kind,
        operation,
        value,
      }) || '—'
    );
  };

  const first = accessors.find(
    (path) => getOwn(columns, path) && ![undefined, 'count'].includes(getOwn(summary, path)),
  );

  return sections.map((section) => {
    const values = subtotals.byGroup.get(section.key) ?? {};

    if (section.table) {
      return (
        <SubtotalRow
          accessors={accessors}
          format={format}
          key={section.key}
          table={section.table}
          tooMany={subtotals.tooMany}
          values={values}
        />
      );
    }

    if (!section.heading || !first) return null;

    const operation = getOwn(summary, first);
    const column = getOwn(columns, first);
    const label = operation && column ? getSummaryLabel(operation, column.kind) : '';

    return createPortal(
      <span
        className="fb-list-group__total"
        title={subtotals.tooMany ? 'Too many groups to total' : label}
      >
        {format(first, values[first])}
      </span>,
      section.heading,
      section.key,
    );
  });
}

function SubtotalRow({
  accessors,
  format,
  table,
  tooMany,
  values,
}: {
  accessors: string[];
  format: Format;
  table: HTMLTableElement;
  tooMany: boolean;
  values: Record<string, unknown>;
}) {
  const slot = useTableSlot(table, 'subtotal', 'fb-list-subtotal');

  if (!slot) return null;

  const labelAt = accessors.findIndex((accessor) => accessor && !accessor.startsWith('_'));

  return createPortal(
    <tr title={tooMany ? 'Too many groups to total' : undefined}>
      {accessors.map((accessor, index) => {
        const text = format(accessor, values[accessor]);
        const value = text ? <span className="fb-list-subtotal__value">{text}</span> : null;

        if (index === labelAt) {
          return (
            <th
              className="fb-list-subtotal__cell"
              data-column={accessor}
              key={accessor}
              scope="row"
            >
              <span className="fb-list-subtotal__label">Subtotal</span>
              {value}
            </th>
          );
        }

        return (
          <td
            className="fb-list-subtotal__cell"
            data-column={accessor || undefined}
            key={accessor || index}
          >
            {value}
          </td>
        );
      })}
    </tr>,
    slot,
  );
}
