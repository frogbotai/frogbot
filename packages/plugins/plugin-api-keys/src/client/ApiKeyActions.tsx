'use client';

import './styles.css';

import { RevokeApiKey } from './RevokeApiKey.js';
import { RotateApiKey } from './RotateApiKey.js';
import type { ApiKeyRow } from './types.js';

/** The list's Actions cell: Rotate for the owner's live keys, then Revoke. */
export function ApiKeyActions({ rowData }: { rowData: ApiKeyRow }) {
  return (
    <div className="api-keys-actions">
      <RotateApiKey rowData={rowData} />
      <RevokeApiKey rowData={rowData} />
    </div>
  );
}
