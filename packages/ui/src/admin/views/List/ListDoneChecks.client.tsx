'use client';

import { useAuth, useConfig } from '@payloadcms/ui';
import { type RefObject, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';

import { setPath } from '../cells.js';
import { canUpdateField } from '../fieldPermissions.js';
import { rowRecordId } from '../panel/recordSteps.js';
import { DoneCheck } from '../records/DoneCheck.client.js';
import { getUseAsDone, isRecordDone } from '../records/state.js';
import { usePageRefresh } from '../records/useLiveRefresh.js';
import { useToggleDone } from '../records/useRecordState.js';
import { LIST_TABLE } from './tableSlot.js';
import { useRowsChange } from './useRowsChange.js';

type Host = { element: HTMLElement; id: string };

const HOST = 'fb-list-done';

function findHosts(container: HTMLElement, titleCell: string): Host[] {
  const hosts: Host[] = [];

  container.querySelectorAll<HTMLElement>(`${LIST_TABLE} tbody > tr`).forEach((row) => {
    const id = rowRecordId(row);
    const cell = row.querySelector<HTMLElement>(`:scope > td.${titleCell}`);
    if (!id || !cell) return;

    let element = cell.querySelector<HTMLElement>(`:scope > .${HOST}`);

    if (!element) {
      element = document.createElement('span');
      element.className = HOST;
      cell.prepend(element);
    }

    hosts.push({ element, id });
  });

  return hosts;
}

function sameHosts(a: Host[], b: Host[]): boolean {
  return a.length === b.length && a.every((host, i) => host.element === b[i].element);
}

/**
 * The check circle at the start of each row's title cell in a list whose collection sets
 * `admin.useAsDone`, as Asana's task list has. A click saves the done checkbox and reloads the
 * rows, and the circle shows the saved state until they are on screen. Without update access to the
 * collection and its done field, or to that row's record, the circle is read-only.
 */
export function ListDoneChecks({
  collectionSlug,
  containerRef,
  doneEditable,
  doneIds,
}: {
  collectionSlug: string;
  containerRef: RefObject<HTMLDivElement | null>;
  /** The rows whose done field this person can update, when that depends on the record. */
  doneEditable?: string[];
  doneIds: string[];
}) {
  const { getEntityConfig } = useConfig();
  const { permissions } = useAuth();
  const refreshPage = usePageRefresh();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const useAsDone = getUseAsDone(collectionConfig);
  const titleCell = `cell-${(collectionConfig.admin.useAsTitle || 'id').replace(/\./g, '__')}`;
  const access = permissions?.collections?.[collectionSlug];
  const canUpdate = Boolean(
    access?.update && useAsDone && canUpdateField(access.fields, useAsDone),
  );

  const [hosts, setHosts] = useState<Host[]>([]);
  const [saved, setSaved] = useState<Record<string, { done: boolean }>>({});

  const showSaved = (doc: Record<string, unknown> & { id: number | string }) => {
    const id = String(doc.id);
    const state = { done: isRecordDone(doc, useAsDone) };

    setSaved((current) => ({ ...current, [id]: state }));

    void refreshPage().then(() =>
      setSaved((current) => {
        if (current[id] !== state) return current;

        const { [id]: _shown, ...rest } = current;

        return rest;
      }),
    );
  };

  const { isDone, toggle } = useToggleDone({ collectionSlug, onSaved: showSaved, useAsDone });

  useRowsChange(
    containerRef,
    useCallback(
      (container) => {
        if (!useAsDone) return;

        setHosts((current) => {
          const next = findHosts(container, titleCell);

          return sameHosts(current, next) ? current : next;
        });
      },
      [titleCell, useAsDone],
    ),
  );

  if (!useAsDone) return null;

  const done = new Set(doneIds);
  const editable = doneEditable && new Set(doneEditable);

  return hosts.map(({ element, id }) =>
    createPortal(
      <DoneCheck
        disabled={!canUpdate || (editable ? !editable.has(id) : false)}
        done={isDone({ id, ...setPath(useAsDone, saved[id]?.done ?? done.has(id)) })}
        onToggle={(next) => void toggle({ id }, next)}
      />,
      element,
      id,
    ),
  );
}
