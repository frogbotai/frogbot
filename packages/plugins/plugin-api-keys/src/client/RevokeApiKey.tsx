'use client';

import './styles.css';

import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Label,
} from '@frogbotai/ui';
import { useConfig, useListQuery, useRouteCache } from '@frogbotai/ui/admin';
import { useId, useState } from 'react';

import type { ApiKeyRow } from './types.js';

function madeLabel(count: number | null | undefined) {
  if (typeof count !== 'number') return 'Also revoke the keys it made';

  return count === 1 ? 'Also revoke the key it made' : `Also revoke the ${count} keys it made`;
}

export function RevokeApiKey({ rowData }: { rowData: ApiKeyRow }) {
  const { config } = useConfig();
  const { collectionSlug } = useListQuery();
  const { clearRouteCache } = useRouteCache();
  const cascadeId = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [error, setError] = useState<string>();
  const [made, setMade] = useState<number | null>();
  const [cascade, setCascade] = useState(true);

  async function countMade() {
    try {
      const response = await fetch(
        `${config.routes.api}/${collectionSlug}/${rowData.id}/minted-count`,
      );

      const result = (await response.json()) as { count?: unknown };

      setMade(response.ok && typeof result.count === 'number' ? result.count : null);
    } catch {
      setMade(null);
    }
  }

  function changeOpen(next: boolean) {
    if (next) {
      setError(undefined);
      setMade(undefined);
      setCascade(true);
      void countMade();
    }

    setOpen(next);
  }

  const counting = made === undefined;
  const asksCascade = !counting && made !== 0;

  async function revoke() {
    if (counting) return;

    setLoading(true);
    setError(undefined);
    const response = await fetch(`${config.routes.api}/${collectionSlug}/${rowData.id}/revoke`, {
      method: 'POST',
      ...(asksCascade && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cascade }),
      }),
    });

    setLoading(false);
    if (!response.ok) {
      const result = (await response.json()) as { detail?: string };

      setError(result.detail ?? 'Unable to revoke API key');

      return;
    }

    setOpen(false);
    setRevoked(true);
    clearRouteCache();
  }

  if (revoked || rowData.revokedAt) return <span>Revoked</span>;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" type="button" variant="secondary">
          Revoke
        </Button>
      </DialogTrigger>
      <DialogContent className="api-keys-dialog" withCloseButton={false}>
        <DialogTitle>Revoke API Key</DialogTitle>
        <DialogDescription>
          This will immediately disable {rowData.name ?? 'this key'}. Any scripts or tools using
          this key will stop working. This cannot be undone.
        </DialogDescription>
        {asksCascade ? (
          <div className="api-keys-dialog__cascade">
            <Checkbox
              checked={cascade}
              disabled={loading}
              id={cascadeId}
              onCheckedChange={(checked) => setCascade(checked === true)}
            />
            <Label htmlFor={cascadeId}>{madeLabel(made)}</Label>
          </div>
        ) : null}
        {error ? (
          <p className="api-keys-dialog__error" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="secondary" onClick={() => changeOpen(false)} type="button">
            Cancel
          </Button>
          <Button disabled={loading || counting} onClick={revoke} type="button">
            {loading ? 'Revoking…' : 'Revoke key'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
