'use client';

import './PanelMessage.css';

import { Button, useAuth, useTranslation } from '@payloadcms/ui';
import { useState } from 'react';

import DeleteIcon from '../../../icons/icons/DeleteIcon.js';
import InfoCircleIcon from '../../../icons/icons/InfoCircleIcon.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { useSaveRecord } from '../records/saveRecord.js';
import { useRecordChanges } from '../records/useRecordChanges.js';

/** Why the panel couldn't show its record: it failed to load, is gone or unreadable, or is in the trash. */
export type PanelError = { kind: 'load' | 'missing' | 'trashed'; message?: string };

const baseClass = 'fb-record-panel-message';

/**
 * What the panel body shows in place of a record it can't show, so the panel stays open and
 * `?record=` stays in the URL. A load failure offers Retry and Open full page. A missing or
 * unreadable record offers Close. A trashed record offers Restore to whoever can update the
 * collection, which clears `deletedAt` and loads it again. A change to the record made elsewhere,
 * such as a restore, loads it again too.
 */
export function PanelMessage({
  collectionSlug,
  error,
  id,
  onClose,
  onExpand,
  onRetry,
}: {
  collectionSlug: string;
  error: PanelError;
  /** The record's id, for Restore and for hearing about changes to it. */
  id?: string;
  onClose: () => void;
  onExpand: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const { permissions } = useAuth();
  const labels = useRecordLabels();
  const saveRecord = useSaveRecord();
  const [restoring, setRestoring] = useState(false);

  useRecordChanges({
    collections: id === undefined ? [] : [collectionSlug],
    onChange: ({ changes, resync }) => {
      if (resync || changes.some((change) => String(change.id) === id)) onRetry();
    },
  });

  const { singular } = labels(collectionSlug);
  const canRestore =
    error.kind === 'trashed' &&
    id !== undefined &&
    Boolean(permissions?.collections?.[collectionSlug]?.update);

  const restore = async () => {
    if (!id) return;
    setRestoring(true);

    try {
      await saveRecord({
        collectionSlug,
        extraQuery: { trash: true },
        id,
        patch: { deletedAt: null },
        retry: () => void restore(),
      });

      onRetry();
    } catch {
    } finally {
      setRestoring(false);
    }
  };

  const heading =
    error.kind === 'load'
      ? `Couldn't load this ${singular}`
      : error.kind === 'trashed'
        ? `This ${singular} is in the trash`
        : `This ${singular} was deleted or you don't have access.`;

  return (
    <div
      className={baseClass}
      data-kind={error.kind}
      role={error.kind === 'load' ? 'alert' : 'status'}
    >
      <div className={`${baseClass}__icon`}>
        {error.kind === 'load' ? (
          <InfoCircleIcon aria-hidden size={24} />
        ) : (
          <DeleteIcon aria-hidden size={24} />
        )}
      </div>
      <p className={`${baseClass}__heading`}>{heading}</p>
      {error.kind === 'load' ? (
        <p className={`${baseClass}__detail`}>
          {error.message || 'Check your connection and try again.'}
        </p>
      ) : null}
      <div className={`${baseClass}__actions`}>
        {error.kind === 'load' ? (
          <>
            <Button buttonStyle="primary" margin={false} onClick={onRetry} size="medium">
              Retry
            </Button>
            <Button buttonStyle="secondary" margin={false} onClick={onExpand} size="medium">
              Open full page
            </Button>
          </>
        ) : (
          <>
            {canRestore ? (
              <Button
                buttonStyle="primary"
                disabled={restoring}
                margin={false}
                onClick={() => void restore()}
                size="medium"
              >
                {t('general:restore')}
              </Button>
            ) : null}
            <Button
              buttonStyle={canRestore ? 'secondary' : 'primary'}
              margin={false}
              onClick={onClose}
              size="medium"
            >
              {t('general:close')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
