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
import { useEffect, useState } from 'react';

import { type ApiKeyRow, RevokeApiKey } from './ApiKeysManager.js';
import { NewKey } from './NewKey.js';

const idOf = (value: unknown) =>
  String(typeof value === 'object' && value !== null && 'id' in value ? value.id : value);

const ownerReads = new Map<string, { ids: Set<string>; owners: Promise<Map<string, string>> }>();

function readOwner(api: string, collectionSlug: string, id: string): Promise<string | undefined> {
  const key = `${api}/${collectionSlug}`;
  let read = ownerReads.get(key);

  if (!read) {
    const ids = new Set<string>();
    const owners = Promise.resolve().then(async () => {
      ownerReads.delete(key);
      const params = new URLSearchParams({
        depth: '0',
        limit: String(ids.size),
        'select[owner]': 'true',
        'where[id][in]': [...ids].join(','),
      });

      const response = await fetch(`${key}?${params}`);
      const { docs = [] } = response.ok
        ? ((await response.json()) as { docs?: { id: unknown; owner?: unknown }[] })
        : {};

      return new Map(docs.map((doc) => [idOf(doc.id), idOf(doc.owner)]));
    });

    read = { ids, owners };
    ownerReads.set(key, read);
  }

  read.ids.add(id);

  return read.owners.then((owners) => owners.get(id));
}

function useOwner(rowData: ApiKeyRow): string | undefined {
  const { config } = useConfig();
  const { collectionSlug } = useListQuery();
  const [owner, setOwner] = useState<string>();
  const known = rowData.owner === undefined ? undefined : idOf(rowData.owner);

  useEffect(() => {
    if (known !== undefined || rowData.revokedAt) return;
    let current = true;

    void readOwner(config.routes.api, collectionSlug, idOf(rowData.id)).then((read) => {
      if (current) setOwner(read);
    });

    return () => {
      current = false;
    };
  }, [collectionSlug, config.routes.api, known, rowData.id, rowData.revokedAt]);

  return known ?? owner;
}

/** Rotate for a live key the signed-in user owns: a new key with the same settings, old one off. */
export function RotateApiKey({ rowData }: { rowData: ApiKeyRow }) {
  const { config } = useConfig();
  const { user } = useAuth();
  const { collectionSlug } = useListQuery();
  const { clearRouteCache } = useRouteCache();
  const owner = useOwner(rowData);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [token, setToken] = useState<string>();
  const [error, setError] = useState<string>();

  if (rowData.revokedAt || !user || owner !== idOf(user.id)) return null;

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
