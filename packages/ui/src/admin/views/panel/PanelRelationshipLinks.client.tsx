'use client';

import { useAuth, useForm } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { useEffect, useRef } from 'react';

import { findPanelField } from './config.js';
import { usePanelLayout } from './PanelConfig.client.js';
import { useRecordPanel } from './RecordPanelProvider.client.js';

const SINGLE = 'relationship--single-value';
const MULTI = 'relationship--multi-value-label';
const TOGGLER = `.${SINGLE}__drawer-toggler, .${MULTI}__drawer-toggler`;
const READ_ONLY_CHIP = `.relationship--read-only :is(.${SINGLE}, .${MULTI})`;

/** Marks a chip's open button that opens its record in the panel, for its arrow icon. */
export const PANEL_OPEN_CLASS = 'fb-panel-open';

type Related = { collection: string; id: number | string };

const FIELD = '.field-type.relationship[id^="field-"]';

function relatedAt(field: ClientField, value: unknown, index: number): Related | undefined {
  if (field.type !== 'relationship') return undefined;

  const item: unknown = Array.isArray(value) ? value[index] : value;

  if (typeof item === 'object' && item !== null && 'relationTo' in item && 'value' in item) {
    const { relationTo, value: related } = item as { relationTo: string; value: unknown };

    return toRelated(relationTo, related);
  }

  return typeof field.relationTo === 'string' ? toRelated(field.relationTo, item) : undefined;
}

function toRelated(collection: string, value: unknown): Related | undefined {
  if (typeof value === 'number' || typeof value === 'string') return { collection, id: value };

  if (typeof value === 'object' && value !== null && 'id' in value) {
    return toRelated(collection, value.id);
  }

  return undefined;
}

/**
 * Sends a relationship chip's open button inside the panel to the record panel, in place of
 * Payload's document drawer: the related record opens as a stacked panel when the user can read
 * its collection and it has the panel, and on its edit page otherwise; a Cmd, Ctrl, Shift or
 * middle click opens a new tab. A read-only field opens the record from the whole chip. Fields
 * the panel can't find by path, such as those in arrays and blocks, keep Payload's drawer, and so
 * does a has-many field while some of its chips are still loading, since chips match values by
 * position.
 */
export function PanelRelationshipLinks() {
  const ref = useRef<HTMLSpanElement>(null);
  const layout = usePanelLayout();
  const { getDataByPath } = useForm();
  const { open } = useRecordPanel();
  const { permissions } = useAuth();
  const latest = useRef({ getDataByPath, layout, open, permissions });

  useEffect(() => {
    latest.current = { getDataByPath, layout, open, permissions };
  });

  useEffect(() => {
    const panel = ref.current?.closest<HTMLElement>('.fb-record-panel__body');
    if (!panel) return;

    const resolve = (chip: Element) => {
      const { getDataByPath: read, layout: current, permissions: access } = latest.current;
      const element = chip.closest<HTMLElement>(FIELD);
      if (!element || !current) return undefined;

      const path = element.id.slice('field-'.length).replaceAll('__', '.');
      const found = findPanelField(current.collectionConfig.fields, path);
      if (
        !found ||
        (found.field.type === 'relationship' && found.field.admin?.allowEdit === false)
      ) {
        return undefined;
      }

      const value: unknown = read(path);
      const chips = [...element.querySelectorAll(`.${MULTI}`)];
      if (Array.isArray(value) && chips.length !== value.length) return undefined;

      const root = chip.closest(`.${MULTI}`);
      const index = root ? chips.indexOf(root) : 0;
      const related = relatedAt(found.field, value, index);

      return related && access?.collections?.[related.collection]?.read ? related : undefined;
    };

    const label = () => {
      for (const toggler of panel.querySelectorAll<HTMLElement>(TOGGLER)) {
        if (toggler.classList.contains(PANEL_OPEN_CLASS) || !resolve(toggler)) continue;

        const titled =
          toggler.closest('[title]') ??
          toggler.closest(`.${SINGLE}`)?.querySelector(`.${SINGLE}__text[title]`);

        const title = titled?.getAttribute('title');
        toggler.classList.add(PANEL_OPEN_CLASS);
        if (title) toggler.setAttribute('aria-label', `Open ${title}`);
      }
    };

    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 && event.button !== 1) return;

      const target = event.target as Element | null;
      const chip = target?.closest(TOGGLER) ?? target?.closest(READ_ONLY_CHIP);
      if (!chip || !panel.contains(chip)) return;

      const related = resolve(chip);
      if (!related) return;

      event.preventDefault();
      event.stopPropagation();

      const { button, ctrlKey, metaKey, shiftKey } = event;

      latest.current.open(related.id, {
        button,
        collection: related.collection,
        ctrlKey,
        from: 'panel',
        metaKey,
        shiftKey,
      });
    };

    label();

    const observer = new MutationObserver(label);

    observer.observe(panel, { childList: true, subtree: true });
    panel.addEventListener('click', onClick, true);
    panel.addEventListener('auxclick', onClick, true);

    return () => {
      observer.disconnect();
      panel.removeEventListener('click', onClick, true);
      panel.removeEventListener('auxclick', onClick, true);
    };
  }, []);

  return <span hidden ref={ref} />;
}
