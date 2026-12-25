'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from '@frogbotai/ui';
import { useAuth, useConfig, useListQuery, useRouteCache } from '@frogbotai/ui/admin';
import { RotateIcon } from '@frogbotai/ui/icons';
import { useState } from 'react';

import { type ApiKeyRow, RevokeApiKey } from './ApiKeysManager.js';
import { NewKey } from './NewKey.js';

const idOf = (value: unknown) =>
  String(typeof value === 'object' && value !== null && 'id' in value ? value.id : value);

/** Rotate for a live key the signed-in user owns: a new key with the same settings, old one off. */
export function RotateApiKey({ rowData }: { rowData: ApiKeyRow }) {
  const { config } = useConfig();
  const { user } = useAuth();
  const { collectionSlug } = useListQuery();
  const { clearRouteCache } = useRouteCache();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();

  if (rowData.revokedAt || !user || idOf(rowData.owner) !== idOf(user.id)) return null;

  function changeOpen(next: boolean) {
    if (next) {
      setToken(undefined);
      setError(undefined);
    } else if (token) {
      clearRouteCache();
    }

    setOpen(next);
  }

  async function rotate() {
    setLoading(true);
    setError(undefined);
    const response = await fetch(`${config.routes.api}/${collectionSlug}/${rowData.id}/rotate`, {
      method: 'POST',
    });

    const result = (await response.json()) as { token?: string; detail?: string };

    setLoading(false);
    if (!response.ok || !result.token) {
      setError(result.detail ?? 'Unable to rotate API key');

      return;
    }

    setToken(result.token);
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" type="button" variant="secondary">
          <RotateIcon size={16} />
          Rotate
        </Button>
      </DialogTrigger>
      <DialogContent className="api-keys-dialog" withCloseButton={false}>
        <DialogTitle>Rotate API Key</DialogTitle>
        {token ? (
          <>
            <NewKey
              message="New key generated! Copy it now — you won't see it again."
              token={token}
            />
            <p className="api-keys-dialog__hint">The old key has stopped working.</p>
          </>
        ) : (
          <DialogDescription>
            This makes a new key for {rowData.name ?? 'this key'} with the same name, expiry and
            limits, and turns the old key off right away. Update anything that uses it.
          </DialogDescription>
        )}
        {error ? (
          <p className="api-keys-dialog__error" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="secondary" onClick={() => changeOpen(false)} type="button">
            {token ? 'Close' : 'Cancel'}
          </Button>
          {token ? null : (
            <Button disabled={loading} onClick={rotate} type="button">
              {loading ? 'Rotating…' : 'Rotate key'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The list's Actions cell: Rotate for the owner's live keys, then Revoke. */
export function ApiKeyActions({ rowData }: { rowData: ApiKeyRow }) {
  return (
    <div className="api-keys-actions">
      <RotateApiKey rowData={rowData} />
      <RevokeApiKey rowData={rowData} />
    </div>
  );
}
