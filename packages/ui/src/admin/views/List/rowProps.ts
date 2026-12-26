import type { PayloadRequest, SanitizedCollectionConfig, SanitizedPermissions } from 'payload';

import { getOptionColors } from '../../fields/optionColor.js';
import { getPath } from '../cells.js';
import { resolveFieldAtPath } from '../fieldPath.js';
import { selectPath } from '../groups/resolve.js';
import { getUseAsDone, isRecordDone } from '../records/state.js';
import { getEditableColumns } from './cellEdit/editable.js';
import { findEditableCells, isUnconditional, readCellValues } from './cellEdit/editableCells.js';
import type { ListRuntimeView } from './listState.js';

type Row = Record<string, unknown>;

/** What the list adds to a set of rows, by row id: done marks, editable cells and row colors. */
export type RowProps = {
  /** Each row's own values for the editable columns, by row id and path. */
  cellValues?: Record<string, Record<string, unknown>>;
  /** The rows whose done field this person can update, when that depends on the record. */
  doneEditable?: string[];
  /** The done records among the rows, from `admin.useAsDone`. */
  doneIds?: string[];
  /** The columns each row can edit, by row id, when that depends on the record. */
  editableCells?: Record<string, string[]>;
  /** Each row's option color by record id, from the view's `color`. */
  rowColors?: Record<string, string>;
};

async function findDoneIds({
  collectionSlug,
  docs,
  req,
  trash,
  useAsDone,
}: {
  collectionSlug: string;
  docs: Row[];
  req: PayloadRequest;
  trash: boolean;
  useAsDone: string | undefined;
}): Promise<string[] | undefined> {
  if (!useAsDone) return undefined;

  const unread = docs.filter((doc) => getPath(doc, useAsDone) === undefined).map((doc) => doc.id);
  const read = unread.length
    ? await req.payload.find({
        collection: collectionSlug,
        depth: 0,
        limit: unread.length,
        overrideAccess: false,
        pagination: false,
        req,
        select: selectPath(useAsDone),
        trash,
        where: { id: { in: unread } },
      })
    : { docs: [] };

  const doneElsewhere = new Set(
    (read.docs as Row[]).filter((doc) => isRecordDone(doc, useAsDone)).map((doc) => doc.id),
  );

  return docs
    .filter((doc) => isRecordDone(doc, useAsDone) || doneElsewhere.has(doc.id))
    .map((doc) => String(doc.id));
}

function findRowColors({
  collectionConfig,
  color,
  rows,
}: {
  collectionConfig: SanitizedCollectionConfig;
  color: string | undefined;
  rows: Row[];
}): Record<string, string> | undefined {
  const field = color ? resolveFieldAtPath(collectionConfig.fields, color)?.field : undefined;
  const colors = field ? getOptionColors(field) : undefined;

  if (!color || !colors) return undefined;

  return Object.fromEntries(
    rows.flatMap((row) => {
      const value: unknown = getPath(row, color);
      const key = String(Array.isArray(value) ? value[0] : value);

      return Object.hasOwn(colors, key) ? [[String(row.id), colors[key]]] : [];
    }),
  );
}

/**
 * Reads what the list adds to a set of rows, and the columns this person can edit in place.
 * Without a `view`, as in the trash, no column is editable and no row has a color.
 */
export async function readRowProps({
  collectionConfig,
  columns,
  docs,
  permissions,
  req,
  trash = false,
  view,
}: {
  collectionConfig: SanitizedCollectionConfig;
  /** The columns the list shows. */
  columns: string[];
  docs: Row[];
  permissions?: SanitizedPermissions;
  req: PayloadRequest;
  trash?: boolean;
  view?: ListRuntimeView;
}): Promise<{ editableColumns: string[]; rowProps: RowProps }> {
  const useAsDone = getUseAsDone(collectionConfig);
  const doneIds = await findDoneIds({
    collectionSlug: collectionConfig.slug,
    docs,
    req,
    trash,
    useAsDone,
  });

  const doneCells =
    doneIds && useAsDone && !trash
      ? await findEditableCells({ collectionConfig, columns: [useAsDone], docs, req })
      : undefined;

  const doneEditable =
    doneCells &&
    Object.entries(doneCells)
      .filter(([, paths]) => paths.length)
      .map(([id]) => id);

  const editableColumns = view
    ? getEditableColumns({
        columns,
        editable: view.editable,
        fields: collectionConfig.fields,
        permissions: permissions?.collections?.[collectionConfig.slug],
      })
    : [];

  const editableCells = await findEditableCells({
    collectionConfig,
    columns: editableColumns,
    docs,
    req,
  });

  return {
    editableColumns,
    rowProps: {
      cellValues: readCellValues({
        columns: editableColumns.filter((path) => isUnconditional(collectionConfig.fields, path)),
        docs,
      }),
      doneEditable,
      doneIds,
      editableCells,
      rowColors: view
        ? findRowColors({ collectionConfig, color: view.color, rows: docs })
        : undefined,
    },
  };
}
