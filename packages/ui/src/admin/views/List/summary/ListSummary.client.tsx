'use client';

import './ListSummary.css';

import { getTranslation } from '@payloadcms/translations';
import {
  Popup,
  PopupList,
  useConfig,
  useLocale,
  useServerFunctions,
  useTableColumns,
  useTranslation,
} from '@payloadcms/ui';
import type { SummaryOperation } from 'frogbot';
import type { ClientField, Where } from 'payload';
import { type RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useRecordDateContext } from '../../../fields/ViewerTime/index.client.js';
import { patchPreference } from '../../preferences.js';
import { headerAccessor } from '../grid/grid.js';
import { GroupSubtotals } from './GroupSubtotals.client.js';
import {
  buildSummaryRequest,
  formatSummary,
  getOwn,
  getSummaryLabel,
  resolveSummary,
  type SummaryChoice,
  type SummaryChoices,
  type SummaryColumn,
} from './summary.js';
import { useListSummary } from './useListSummary.js';

const baseClass = 'fb-list-summary';

export type ListSummaryProps = {
  /** The fingerprint of the view's `summary`, saved with a choice so a config change resets it. */
  base?: string;
  collectionSlug: string;
  /** The columns the aggregate can total, keyed by path, resolved on the server. */
  columns: Record<string, SummaryColumn>;
  containerRef: RefObject<HTMLElement | null>;
  defaults?: Record<string, SummaryOperation>;
  /** The list's group field, when grouped: each group then shows its own subtotals. */
  groupBy?: string;
  preferenceKey: string;
  saved: SummaryChoices;
  /** The page the server rendered; a page change alone keeps the totals. */
  page?: number;
  /** A fingerprint of the rows and counts the server rendered, so totals refetch after a save. */
  version?: string;
  where?: Where;
};

function findTable(container: HTMLElement | null): HTMLTableElement | null {
  const tables = container?.querySelectorAll<HTMLTableElement>(
    '.table:not(.table--drag-preview) table',
  );

  return tables?.length ? tables[tables.length - 1] : null;
}

type TableTarget = { accessors: string[]; table: HTMLTableElement };

function readTarget(container: HTMLElement): TableTarget | null {
  const table = findTable(container);
  const header = table?.tHead?.rows[0];

  if (!table || !header) return null;

  return {
    accessors: Array.from(header.cells, headerAccessor),
    table,
  };
}

function useTableTarget(containerRef: RefObject<HTMLElement | null>): TableTarget | null {
  const [target, setTarget] = useState<TableTarget | null>(null);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    const update = () =>
      setTarget((current) => {
        const next = readTarget(container);

        return current?.table === next?.table &&
          current?.accessors.join('\n') === next?.accessors.join('\n')
          ? current
          : next;
      });

    update();

    const observer = new MutationObserver(update);

    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [containerRef]);

  return target;
}

/**
 * The list's footer row: one total per column across every page, in a `<tfoot>` inside Payload's
 * table so it shares the columns' widths and horizontal scroll. Each cell's menu picks the total,
 * saved in the user's view preference.
 */
export function ListSummary({
  base,
  collectionSlug,
  columns,
  containerRef,
  defaults,
  groupBy,
  page,
  preferenceKey,
  saved,
  version,
  where,
}: ListSummaryProps) {
  const { config } = useConfig();
  const { serverFunction } = useServerFunctions();
  const { i18n } = useTranslation();
  const dates = useRecordDateContext();
  const { columns: tableColumns } = useTableColumns();
  const target = useTableTarget(containerRef);
  const locale = useLocale();
  const savedKey = JSON.stringify(saved);
  const [choices, setChoices] = useState(saved);

  useEffect(() => {
    setChoices(JSON.parse(savedKey) as SummaryChoices);
  }, [savedKey]);

  const accessors =
    target?.accessors ??
    tableColumns.filter((column) => column.active).map((column) => column.accessor);

  const fields = new Map(tableColumns.map((column) => [column.accessor, column.field]));
  const summary = resolveSummary({ columns, defaults, saved: choices });

  const body = buildSummaryRequest({
    paths: accessors.filter((path) => Object.hasOwn(columns, path)),
    locale: config.localization ? locale?.code : undefined,
    summary,
    where,
  });

  const values = useListSummary({ api: config.routes.api, body, collectionSlug, page, version });

  const choose = async (path: string, choice: SummaryChoice) => {
    const next = { ...choices };

    if (choice === (getOwn(defaults, path) ?? 'none')) delete next[path];
    else next[path] = choice;

    setChoices(next);

    await patchPreference({
      key: preferenceKey,
      patch: {
        summary: Object.keys(next).length ? next : undefined,
        ...(base ? { base: { summary: Object.keys(next).length ? base : null } } : {}),
      },
      serverFunction,
    });
  };

  if (!Object.keys(columns).length) return null;

  const footer = target
    ? createPortal(
        <tfoot className={baseClass}>
          <tr>
            {accessors.map((accessor, index) => {
              const column = getOwn(columns, accessor);
              const field = fields.get(accessor);

              if (!column && index === 0) {
                return (
                  <th
                    className={`${baseClass}__cell`}
                    data-column={accessor || undefined}
                    key={accessor || index}
                    scope="row"
                  >
                    <span className={`${baseClass}__row-label`}>Summary</span>
                  </th>
                );
              }

              if (!column) {
                return (
                  <td
                    className={`${baseClass}__cell`}
                    data-column={accessor || undefined}
                    key={accessor || index}
                  />
                );
              }

              const operation = getOwn(summary, accessor);

              return (
                <td className={`${baseClass}__cell`} data-column={accessor} key={accessor}>
                  <SummaryCell
                    column={column}
                    field={field}
                    onChoose={(choice) => void choose(accessor, choice)}
                    operation={operation}
                    path={accessor}
                    value={
                      operation && values
                        ? formatSummary({
                            dates,
                            field,
                            i18n,
                            kind: column.kind,
                            operation,
                            value: values[accessor],
                          })
                        : ''
                    }
                  />
                </td>
              );
            })}
          </tr>
        </tfoot>,
        target.table,
      )
    : null;

  return (
    <>
      {footer}
      {groupBy ? (
        <GroupSubtotals
          accessors={accessors}
          body={body}
          collectionSlug={collectionSlug}
          columns={columns}
          containerRef={containerRef}
          fields={fields}
          groupBy={groupBy}
          summary={summary}
          version={version}
        />
      ) : null}
    </>
  );
}

function SummaryCell({
  column,
  field,
  onChoose,
  operation,
  path,
  value,
}: {
  column: SummaryColumn;
  field?: ClientField;
  onChoose: (choice: SummaryChoice) => void;
  operation?: SummaryOperation;
  path: string;
  value: string;
}) {
  const { i18n } = useTranslation();
  const label = field && 'label' in field ? field.label : undefined;
  const name =
    typeof label === 'string' || (label && typeof label === 'object')
      ? getTranslation(label, i18n)
      : path;

  const title = operation ? getSummaryLabel(operation, column.kind) : 'Summarize';

  return (
    <Popup
      button={
        <button
          className={`${baseClass}__button fb-slide-none${operation ? '' : ` ${baseClass}__button--empty`}`}
          type="button"
        >
          <span className={`${baseClass}__label`}>{title}</span>
          {value ? <span className={`${baseClass}__value`}>{value}</span> : null}
        </button>
      }
      buttonAriaLabel={`${name}: ${[title, value].filter(Boolean).join(' ')}`}
      buttonType="custom"
      className={`${baseClass}__popup`}
      horizontalAlign="left"
      id={`list-summary-${path.replace(/\./g, '__')}`}
      popupType="menu"
      render={({ close }) => (
        <PopupList.ButtonGroup>
          {[...column.operations, 'none' as const].map((choice) => (
            <PopupList.Button
              active={(operation ?? 'none') === choice}
              key={choice}
              onClick={() => {
                onChoose(choice);
                close();
              }}
            >
              {choice === 'none' ? 'None' : getSummaryLabel(choice, column.kind)}
            </PopupList.Button>
          ))}
        </PopupList.ButtonGroup>
      )}
      verticalAlign="top"
    />
  );
}
