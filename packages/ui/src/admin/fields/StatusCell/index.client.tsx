'use client';

import './index.css';

import { useTranslation } from '@payloadcms/ui';
import type { DefaultCellComponentProps } from 'payload';
import { useRef, useState } from 'react';

import { Tooltip } from '../../../components/tooltip.js';

type Status = 'changed' | 'draft' | 'previouslyPublished' | 'published';

const LABELS = {
  changed: 'version:changed',
  draft: 'version:draft',
  previouslyPublished: 'version:previouslyPublished',
  published: 'version:published',
} as const;

const MODIFIERS: Record<Status, string> = {
  changed: 'changed',
  draft: 'draft',
  previouslyPublished: 'previously-published',
  published: 'published',
};

function isStatus(value: unknown): value is Status {
  return typeof value === 'string' && Object.hasOwn(LABELS, value);
}

function clips(element: HTMLElement | null): boolean {
  return element ? element.scrollWidth > element.clientWidth : false;
}

/**
 * The drafts `_status` cell: Payload's badge with a label that fits a 140px column. A draft of a
 * published record reads "Changed", as in the record's header, and keeps "Draft (has published
 * version)" as its tooltip and for screen readers. A narrowed column ends the label in an ellipsis,
 * and then the tooltip shows the whole label. The list grid clips the badge itself; other views
 * clip the label inside it, so both are measured. A value FrogBot doesn't know shows as it is.
 */
export function StatusCell({ cellData }: DefaultCellComponentProps) {
  const { t } = useTranslation();
  const labelRef = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  const value: unknown = Array.isArray(cellData) ? cellData[0] : cellData;

  if (value === null || value === undefined || value === '') return null;

  const known = isStatus(value);
  const label = known ? t(LABELS[value]) : String(value);
  const meaning = value === 'changed' ? t('version:draftHasPublishedVersion') : label;
  const explained = meaning !== label;

  return (
    <Tooltip disabled={!explained && !clipped} label={meaning}>
      <span
        className={`fb-status-cell status-cell status-cell--${known ? MODIFIERS[value] : 'draft'}`}
        onPointerEnter={(event) =>
          setClipped(clips(event.currentTarget) || clips(labelRef.current))
        }
      >
        <span aria-hidden={explained || undefined} className="fb-status-cell__label" ref={labelRef}>
          {label}
        </span>
        {explained ? <span className="fb-status-cell__meaning">{meaning}</span> : null}
      </span>
    </Tooltip>
  );
}
