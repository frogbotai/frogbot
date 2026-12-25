'use client';

import { Badge } from '../../../components/badge.js';
import { ConnectionControls } from './ConnectionControls.js';
import { PieceLogo } from './PieceLogo.js';
import type { ConnectionItem, ConnectionPiece } from './types.js';

export type ConnectionAction = 'default' | 'reconnect' | 'disconnect';

function ConnectionRow({
  connection,
  label,
  piece,
  showDefault,
  busy,
  onAction,
}: {
  connection: ConnectionItem;
  label: string;
  piece?: ConnectionPiece;
  showDefault: boolean;
  busy: boolean;
  onAction: (action: ConnectionAction) => void;
}) {
  const name = connection.account?.label || connection.account?.email || label;
  const email =
    connection.account?.email && connection.account.email !== connection.account.label
      ? connection.account.email
      : undefined;

  return (
    <div className="frogbot-connections__row">
      <div className="frogbot-connections__identity">
        <div>
          <strong>{name}</strong>
          {email && <span className="frogbot-connections__muted">{email}</span>}
        </div>
      </div>
      <div className="frogbot-connections__row-actions">
        {showDefault && connection.isDefault && <Badge variant="accent">Default</Badge>}
        <ConnectionControls
          busy={busy}
          connection={connection}
          name={name}
          piece={piece}
          onDisconnect={() => onAction('disconnect')}
          onReconnect={piece ? () => onAction('reconnect') : undefined}
          onSetDefault={connection.isDefault ? undefined : () => onAction('default')}
        />
      </div>
    </div>
  );
}

/**
 * One piece's linked accounts: a header, then a row per account with Set as default, Reconnect
 * and Disconnect. New accounts are linked from New Connection.
 */
export function ConnectionGroup({
  slug,
  piece,
  connections,
  busy,
  onAction,
}: {
  slug: string;
  piece?: ConnectionPiece;
  connections: ConnectionItem[];
  busy?: number | string;
  onAction: (connection: ConnectionItem, action: ConnectionAction) => void;
}) {
  const label = piece?.label ?? slug;

  return (
    <section className="frogbot-connections__group" aria-label={label}>
      <header className="frogbot-connections__group-header">
        <PieceLogo src={piece?.icon} />
        <div className="frogbot-connections__group-title">
          <strong>{label}</strong>
          <span className="frogbot-connections__muted">
            {connections.length === 1 ? '1 account' : `${connections.length} accounts`}
          </span>
        </div>
      </header>
      <div className="frogbot-connections__rows">
        {connections.map((connection) => (
          <ConnectionRow
            key={connection.id}
            connection={connection}
            label={label}
            piece={piece}
            showDefault={connections.length > 1}
            busy={busy === connection.id}
            onAction={(action) => onAction(connection, action)}
          />
        ))}
      </div>
    </section>
  );
}
