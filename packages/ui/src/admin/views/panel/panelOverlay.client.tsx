'use client';

import { useConfig, useDocumentInfo, useFormFields } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { flattenTopLevelFields } from 'payload/shared';
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { RecordPanelState } from './types.js';

/** The panel's unsaved values for the record it shows, which views draw on top of its row. */
export type PanelOverlay = { collection: string; id: string; values: Record<string, unknown> };

type SetOverlay = Dispatch<SetStateAction<PanelOverlay | undefined>>;

const OverlayContext = createContext<PanelOverlay | undefined>(undefined);
const SetOverlayContext = createContext<SetOverlay | undefined>(undefined);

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
 * rendered again without its edits after "leave anyway".
 */
export function PanelOverlayProvider({
  children,
  state,
}: {
  children: ReactNode;
  state: RecordPanelState;
}) {
  const [overlay, setOverlay] = useState<PanelOverlay>();

  useEffect(() => setOverlay(undefined), [state]);

  return (
    <SetOverlayContext value={setOverlay}>
      <OverlayContext value={overlay}>{children}</OverlayContext>
    </SetOverlayContext>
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
  const setOverlay = use(SetOverlayContext);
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
    if (!setOverlay || !collectionSlug || !record) return;

    const frame = requestAnimationFrame(() => {
      const values = Object.fromEntries(
        names.flatMap((name) => {
          const field = fields[name];

          return field && !same(field.value, field.initialValue) ? [[name, field.value]] : [];
        }),
      );

      setOverlay((current) => {
        const mine = current?.collection === collectionSlug && current.id === record;

        if (!Object.keys(values).length) return mine ? undefined : current;
        if (mine && same(current.values, values)) return current;

        return { collection: collectionSlug, id: record, values };
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [collectionSlug, fields, names, record, setOverlay]);

  useEffect(
    () => () =>
      setOverlay?.((current) =>
        current && current.collection === collectionSlug && current.id === record
          ? undefined
          : current,
      ),
    [collectionSlug, record, setOverlay],
  );

  return null;
}

/**
 * The view's rows with the panel's unsaved values on top of the open record's row, passed through
 * `normalize` when the view derives its row from the record, as calendar and timeline do.
 */
export function useOverlaidRows<T extends { id: number | string }>(
  collectionSlug: string,
  rows: T[],
  normalize?: (row: T) => T,
): T[] {
  const overlay = use(OverlayContext);
  const normalizeRef = useRef(normalize);

  normalizeRef.current = normalize;

  return useMemo(() => {
    if (overlay?.collection !== collectionSlug) return rows;

    return rows.map((row) => {
      if (String(row.id) !== overlay.id) return row;

      const next = { ...row, ...overlay.values };

      return normalizeRef.current ? normalizeRef.current(next) : next;
    });
  }, [collectionSlug, overlay, rows]);
}
