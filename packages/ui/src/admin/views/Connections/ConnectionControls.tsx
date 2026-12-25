'use client';

import { Button } from '../../../components/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../components/dropdown-menu.js';
import { GlowSpinner } from '../../../components/glow-spinner.js';
import DeleteIcon from '../../../icons/icons/DeleteIcon.js';
import MoreHorizontalIcon from '../../../icons/icons/MoreHorizontalIcon.js';
import RefreshIcon from '../../../icons/icons/RefreshIcon.js';
import StarIcon from '../../../icons/icons/StarIcon.js';
import { connectionStatus } from './status.js';
import type { ConnectionItem, ConnectionPiece } from './types.js';

/** A linked account's status, how it was linked, and its options menu. */
export function ConnectionControls({
  busy,
  connection,
  name,
  piece,
  onDisconnect,
  onReconnect,
  onSetDefault,
}: {
  busy: boolean;
  connection: ConnectionItem;
  /** What the menu button is named after: `Options for <name>`. */
  name: string;
  piece?: ConnectionPiece;
  onDisconnect: () => void;
  onReconnect?: () => void;
  onSetDefault?: () => void;
}) {
  const status = connectionStatus(connection, piece?.scopes);

  return (
    <>
      <span className={`frogbot-connections__status frogbot-connections__status--${status}`}>
        {status === 'relink' ? 'needs re-link' : status}
      </span>
      <span className="frogbot-connections__muted">
        {connection.method === 'oauth' ? (piece?.oauthLabel ?? 'OAuth') : 'Static credentials'}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="frogbot-connections__menu"
            disabled={busy}
            aria-label={`Options for ${name}`}
          >
            {busy ? <GlowSpinner delay={200} size={16} /> : <MoreHorizontalIcon size={16} />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {onSetDefault && (
            <DropdownMenuItem onSelect={onSetDefault}>
              <StarIcon size={16} />
              Set as default
            </DropdownMenuItem>
          )}
          {onReconnect && (
            <DropdownMenuItem onSelect={onReconnect}>
              <RefreshIcon size={16} />
              Reconnect
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="frogbot-connections__disconnect" onSelect={onDisconnect}>
            <DeleteIcon size={16} />
            Disconnect
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
