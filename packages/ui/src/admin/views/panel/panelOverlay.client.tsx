'use client';

import { useConfig, useDocumentInfo, useFormFields } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { flattenTopLevelFields } from 'payload/shared';
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { RecordPanelState } from './types.js';

/** The panel's unsaved values for the record it shows, which views draw on top of its row. */
export type PanelOverlay = { collection: string; id: string; values: Record<string, unknown> };

type WriteOverlay = (collection: string, id: string, values?: Record<string, unknown>) => void;

const OverlayContext = createContext<PanelOverlay | undefined>(undefined);
const WriteOverlayContext = createContext<WriteOverlay | undefined>(undefined);
const SOURCE = Symbol('source');

const OVERLAY_TYPES = new Set([
  'checkbox',
  'code',
  'date',
  'email',
  'json',
  'number',
  'point',
  'radio',
  'richText',
  'select',
  'text',
  'textarea',
]);

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Holds the panel's overlay. It clears whenever the panel moves: to another record, closed, or
 * rendered again without its edits after "leave anyway". Only the record the panel shows now can
 * set it, so a form still mounted for the record it left can't write its unsaved values back.
 */
export function PanelOverlayProvider({
  children,
  state,
}: {
  children: ReactNode;
  state: RecordPanelState;
}) {
  const [overlay, setOverlay] = useState<PanelOverlay>();
  const shown = useRef(state);

  shown.current = state;

  useEffect(() => setOverlay(undefined), [state]);

  const write = useCallback<WriteOverlay>((collection, id, values) => {
    const current = shown.current;

    if (current.mode !== 'edit' || current.collection !== collection || current.id !== id) return;

    setOverlay((previous) => {
      const mine = previous?.collection === collection && previous.id === id;

      if (!values) return mine ? undefined : previous;
      if (mine && same(previous.values, values)) return previous;

      return { collection, id, values };
    });
  }, []);

  return (
    <WriteOverlayContext value={write}>
      <OverlayContext value={overlay}>{children}</OverlayContext>
    </WriteOverlayContext>
  );
}

/**
 * Inside the panel's form: sends the fields changed since the record loaded to the views, once per
 * animation frame, so a card shows what is typed before anything saves. Unmounting the form, as
 * leaving without saving does, takes them back. Only fields whose form value has the row's shape
 * are sent: relationships, uploads and joins hold ids in the form and records in the row, so they
 * show once saved.
 */
export function PanelFieldsBridge() {
  const write = use(WriteOverlayContext);
  const { getEntityConfig } = useConfig();
  const { collectionSlug, id } = useDocumentInfo();
  const fields = useFormFields(([state]) => state);
  const record = id === undefined || id === null || id === '' ? undefined : String(id);
  const entityFields = collectionSlug ? getEntityConfig({ collectionSlug })?.fields : undefined;

  const names = useMemo(
    () =>
      (flattenTopLevelFields(entityFields ?? []) as ClientField[]).flatMap((field) =>
        'name' in field && OVERLAY_TYPES.has(field.type) ? [field.name] : [],
      ),
    [entityFields],
  );

  useEffect(() => {
    if (!write || !collectionSlug || !record) return;

    const frame = requestAnimationFrame(() => {
      const values = Object.fromEntries(
        names.flatMap((name) => {
          const field = fields[name];

          return field && !same(field.value, field.initialValue) ? [[name, field.value]] : [];
        }),
      );

      write(collectionSlug, record, Object.keys(values).length ? values : undefined);
    });

    return () => cancelAnimationFrame(frame);
  }, [collectionSlug, fields, names, record, write]);

  useEffect(
    () => () => {
      if (write && collectionSlug && record) write(collectionSlug, record);
    },
    [collectionSlug, record, write],
  );

  return null;
}

/**
 * Wraps a calendar's or timeline's `normalize` so each row it makes keeps the record it came from,
 * and `useOverlaidRows` can put the panel's values on that record before normalizing it again.
 */
export function keepSource<T extends object>(
  normalize: (doc: Record<string, unknown>) => T,
): (doc: Record<string, unknown>) => T {
  return (doc) => Object.assign(normalize(doc), { [SOURCE]: doc });
}

/**
 * The view's rows with the panel's unsaved values on top of the open record's row. A view that
 * derives its rows from records, as calendar and timeline do, passes the `normalize` it wrapped in
 * `keepSource`, so the values go on the record before it is normalized, never on the derived row.
 */
export function useOverlaidRows<T extends { id: number | string }>(
  collectionSlug: string,
  rows: T[],
  normalize?: (doc: Record<string, unknown>) => T,
): T[] {
  const overlay = use(OverlayContext);
  const normalizeRef = useRef(normalize);

  normalizeRef.current = normalize;

  return useMemo(() => {
    if (overlay?.collection !== collectionSlug) return rows;

    return rows.map((row) => {
      if (String(row.id) !== overlay.id) return row;

      const recalc = normalizeRef.current;

      if (!recalc) return { ...row, ...overlay.values };

      const source = SOURCE in row ? row[SOURCE] : undefined;
      const doc: Record<string, unknown> =
        source && typeof source === 'object' ? { ...source } : { ...row };

      return recalc({ ...doc, ...overlay.values });
    });
  }, [collectionSlug, overlay, rows]);
}
