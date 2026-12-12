'use client';

import './styles.css';

import { useAuth, useConfig, useDocumentInfo } from '@frogbotai/ui/admin';
import { useEffect, useMemo, useState } from 'react';

import type { DriveItemKind } from '../types.js';
import { createRestDriveAdapter, type DriveDetails } from './adapter.js';
import { DriveLoading } from './DriveLoading.js';
import { SharingEditor } from './SharingEditor.js';

export type ShareFieldProps = {
  /** Whether the edit view shows a file or a folder. */
  kind: DriveItemKind;
};

type Permissions = ReturnType<typeof useDocumentInfo>['docPermissions'];

function maySave(permissions: Permissions): boolean {
  if (!permissions?.update) return false;

  const fields = permissions.fields;

  if (fields === true) return true;

  const viewers = fields?.viewers;

  return viewers === true || viewers?.update === true;
}

/**
 * The Share box in a Drive file's or folder's edit view: the owner, the people it's shared with as
 * Viewer or Editor, General access, and what the folders above pass down. Each change saves at
 * once through `POST /drive/share`, outside the document's form, so saving the document keeps it.
 * Renders nothing until the item exists.
 */
export function ShareField({ kind }: ShareFieldProps) {
  const { docPermissions, id } = useDocumentInfo();
  const { config } = useConfig();
  const { user } = useAuth();
  const apiRoute = config.routes.api;
  const adapter = useMemo(() => createRestDriveAdapter({ apiRoute }), [apiRoute]);
  const key = id === undefined || id === null || id === '' ? undefined : `${kind}:${id}`;
  const item = useMemo(
    () => (key && id !== undefined && id !== null ? { kind, id } : undefined),
    [id, key, kind],
  );

  const [details, setDetails] = useState<{ key: string; value?: DriveDetails; failed?: string }>();
  const loaded = details?.key === key ? details : undefined;

  useEffect(() => {
    if (!item || !key) return;

    const controller = new AbortController();

    adapter.details(item, controller.signal).then(
      (value) => setDetails({ key, value }),
      (failed: unknown) => {
        if (!controller.signal.aborted) {
          setDetails({
            key,
            failed: failed instanceof Error ? failed.message : 'Sharing could not be loaded.',
          });
        }
      },
    );

    return () => controller.abort();
  }, [adapter, item, key]);

  if (!item || !key) return null;

  const value = loaded?.value;
  const owned = value?.owner != null && user?.id != null && String(value.owner) === String(user.id);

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
          editable={!value.deletedAt && maySave(docPermissions)}
          inherited={value.inherited}
          item={item}
          onSaved={(sharing) => setDetails({ key, value: { ...value, sharing } })}
          owner={owned ? 'You' : value.ownerLabel}
          sharing={value.sharing}
        />
      ) : (
        <DriveLoading className="fb-drive-share__note" />
      )}
    </section>
  );
}
