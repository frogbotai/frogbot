'use client';

import { Button, ConfirmationDialog, useSidePanel, useSidePanelLayer } from '@frogbotai/ui';
import { useState } from 'react';

import type { useDriveDraft } from './use-drive-draft.js';

const messages = {
  conflict: 'Someone saved a newer version. Download your edits before opening that version.',
  forbidden: 'You can no longer save this item. Download your edits to keep them.',
  retry: 'Your edits are still here. Check your connection and try again.',
};

function download(content: unknown, title: string, kind: string) {
  const text = typeof content === 'string';
  const suffix = text ? (kind === 'document' ? 'md' : 'txt') : 'json';
  const blob = new Blob([text ? content : JSON.stringify(content, null, 2)], {
    type: text ? 'text/plain' : 'application/json',
  });

  const link = document.createElement('a');

  link.href = URL.createObjectURL(blob);
  link.download = `${title} - edits.${suffix}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

/** Keeps the local draft visible and recoverable until a save or an explicit discard. */
export function DriveSaveError({
  draft,
  retry,
  discard,
  title,
  kind,
}: ReturnType<typeof useDriveDraft> & { title: string; kind: string }) {
  const [confirm, setConfirm] = useState(false);
  const panel = useSidePanel();

  useSidePanelLayer(confirm);

  if (!draft?.failure) return null;

  return (
    <div className="fb-drive-panel__error" role="alert">
      <p>{messages[draft.failure]}</p>
      <div className="fb-drive-panel__error-actions">
        {draft.failure === 'retry' ? (
          <Button onClick={retry} size="sm">
            Retry
          </Button>
        ) : null}
        <Button onClick={() => download(draft.content, title, kind)} size="sm" variant="outline">
          Download edits
        </Button>
        <Button onClick={() => setConfirm(true)} size="sm" variant="ghost">
          Discard changes
        </Button>
      </div>
      <ConfirmationDialog
        description="Your unsaved edits will be lost. The saved version will stay in Drive."
        onConfirm={() => {
          discard();
          panel?.close();
        }}
        onOpenChange={setConfirm}
        open={confirm}
        primaryButtonText="Discard and close"
        secondaryButtonText="Keep editing"
        title="Discard unsaved changes?"
      />
    </div>
  );
}
