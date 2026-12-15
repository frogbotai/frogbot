'use client';

import './index.css';

import { useTranslation } from '@payloadcms/ui';
import type { DefaultCellComponentProps } from 'payload';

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

/**
 * The drafts `_status` cell: Payload's badge with a label that fits a 140px column. A draft of a
 * published record reads "Changed", as in the record's header, and keeps "Draft (has published
 * version)" as its tooltip and for screen readers. A narrowed column ends the label in an ellipsis.
 */
export function StatusCell({ cellData }: DefaultCellComponentProps) {
  const { t } = useTranslation();
  const value: unknown = Array.isArray(cellData) ? cellData[0] : cellData;

  if (!isStatus(value)) return null;

  const label = t(LABELS[value]);
  const meaning = value === 'changed' ? t('version:draftHasPublishedVersion') : label;

  return (
    <span className={`fb-status-cell status-cell status-cell--${MODIFIERS[value]}`} title={meaning}>
      {meaning === label ? (
        <span className="fb-status-cell__label">{label}</span>
      ) : (
        <>
          <span aria-hidden className="fb-status-cell__label">
            {label}
          </span>
          <span className="fb-status-cell__meaning">{meaning}</span>
        </>
      )}
    </span>
  );
}
