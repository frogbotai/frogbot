'use client';

import './styles.css';

import { useAuth, useConfig, useDocumentInfo } from '@frogbotai/ui/admin';
import { useEffect, useMemo, useState } from 'react';

import type { DriveItem, DriveItemKind } from '../types.js';
import { createRestDriveAdapter, type DriveDetails } from './adapter.js';
import { DriveLoading } from './DriveLoading.js';
import { itemKey } from './format.js';
import { SharingEditor } from './SharingEditor.js';

export type ShareFieldProps = {
  /** Whether the edit view shows a file or a folder. */
  kind: DriveItemKind;
};

/**
 * The Share box in a Drive file's or folder's edit view: the owner, the people it's shared with as
 * Viewer or Editor, General access, and what the folders above pass down. Each change saves at
 * once through `POST /drive/share`, outside the document's form, so saving the document keeps it.
 * Renders nothing until the item exists.
 */
export function ShareField({ kind }: ShareFieldProps) {
  const { id } = useDocumentInfo();

  if (id === undefined || id === null || id === '') return null;

  const item: DriveItem = { kind, id };

  return <ShareFieldInner item={item} key={itemKey(item)} />;
}

function ShareFieldInner({ item: { id, kind } }: { item: DriveItem }) {
  const { config } = useConfig();
  const { user } = useAuth();
  const apiRoute = config.routes.api;
  const adapter = useMemo(() => createRestDriveAdapter({ apiRoute }), [apiRoute]);
  const [loaded, setLoaded] = useState<{ value?: DriveDetails; failed?: string }>();

  useEffect(() => {
    const controller = new AbortController();

    adapter.details({ kind, id }, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setLoaded({ value });
      },
      (failed: unknown) => {
        if (!controller.signal.aborted) {
          setLoaded({
            failed: failed instanceof Error ? failed.message : 'Sharing could not be loaded.',
          });
        }
      },
    );

    return () => controller.abort();
  }, [adapter, id, kind]);

  const value = loaded?.value;

  return (
    <section aria-label="Share" className="field-type fb-drive-share-field">
      <h3 className="fb-drive-share-field__title">Share</h3>
      {loaded?.failed ? (
        <p className="fb-drive-share__error" role="alert">
          {loaded.failed}
        </p>
      ) : value ? (
        <SharingEditor
          adapter={adapter}
          details={value}
          onSaved={(sharing) => setLoaded({ value: { ...value, sharing } })}
          user={user?.id}
        />
      ) : (
        <DriveLoading className="fb-drive-share__note" />
      )}
    </section>
  );
}
