'use client';

import { Button, DialogDescription, Tooltip } from '@frogbotai/ui';
import { CopyIcon } from '@frogbotai/ui/icons';
import { useState } from 'react';

/** The key a dialog just made, shown once with a warning and copy controls. */
export function NewKey({ message, token }: { message: string; token: string }) {
  const [copied, setCopied] = useState(false);
  const [hoveredControl, setHoveredControl] = useState<'icon' | 'token'>();

  async function copyToken() {
    await navigator.clipboard.writeText(token);
    setCopied(true);
  }

  function copyHandlers(control: 'icon' | 'token') {
    return {
      onClick: copyToken,
      onMouseEnter: () => {
        setHoveredControl(control);
        setCopied(false);
      },
      onMouseLeave: () => {
        setHoveredControl(undefined);
        setCopied(false);
      },
    };
  }

  return (
    <>
      <DialogDescription className="api-keys-dialog__warning" role="alert">
        {message}
      </DialogDescription>
      <div className="api-keys-dialog__token-row">
        <Tooltip label={copied ? 'Copied' : 'Click to copy'} open={hoveredControl === 'token'}>
          <button
            aria-label="Click to copy API key"
            className="api-keys-dialog__token fb-slide-up-1"
            type="button"
            {...copyHandlers('token')}
          >
            <code>{token}</code>
          </button>
        </Tooltip>
        <Tooltip label={copied ? 'Copied' : 'Copy'} open={hoveredControl === 'icon'}>
          <Button
            aria-label="Copy API key"
            size="icon"
            type="button"
            variant="ghost"
            {...copyHandlers('icon')}
          >
            <CopyIcon />
          </Button>
        </Tooltip>
      </div>
    </>
  );
}
