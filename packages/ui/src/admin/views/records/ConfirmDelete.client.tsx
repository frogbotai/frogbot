'use client';

import {
  Button,
  ConfirmationModal,
  DialogBody,
  DialogCancel,
  DialogConfirm,
  DialogFooter,
  DialogHeader,
  DialogModal,
  useConfig,
  useModal,
} from '@payloadcms/ui';
import type { Where } from 'payload';
import { formatAdminURL } from 'payload/shared';
import * as qs from 'qs-esm';
import { type ReactNode, useEffect, useState } from 'react';

import type { ChatVMWork } from '../../../chat/adapter.js';
import { UnsavedWorkAlert } from '../../../chat/unsaved-work-alert.js';

const PERMANENT_CLASS = 'fb-confirm-delete--permanent';

type ConfirmDeleteProps = {
  body: ReactNode;
  confirmingLabel?: string;
  confirmLabel: string;
  heading: string;
  modalSlug: string;
  onConfirm: () => Promise<void>;
  permanent: boolean;
  vmQuery?: { trash?: boolean; where: Where };
};

function useUnsavedWork(
  query: NonNullable<ConfirmDeleteProps['vmQuery']>,
  enabled: boolean,
): ChatVMWork[] | 'failed' | undefined {
  const { config } = useConfig();
  const url = formatAdminURL({
    apiRoute: config.routes.api,
    path: `/frogbot/chat/unsaved-work${qs.stringify(query, { addQueryPrefix: true })}`,
  });

  const [found, setFound] = useState<{ url: string; vms: ChatVMWork[] | 'failed' }>();

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();

    setFound(undefined);

    fetch(url, { credentials: 'include', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(response.statusText);

        return (await response.json()) as { vms: ChatVMWork[] };
      })
      .then(
        ({ vms }) => setFound({ url, vms }),
        () => {
          if (!controller.signal.aborted) setFound({ url, vms: 'failed' });
        },
      );

    return () => controller.abort();
  }, [enabled, url]);

  return found?.url === url ? found.vms : undefined;
}

/**
 * Payload's confirmation for deleting records. With a `vmQuery`, matching records that have VMs, a permanent delete
 * first says what those VMs hold that nothing else has.
 */
export function ConfirmDelete({ permanent, vmQuery, ...modal }: ConfirmDeleteProps) {
  return vmQuery ? (
    <ConfirmVMDelete permanent={permanent} vmQuery={vmQuery} {...modal} />
  ) : (
    <ConfirmationModal className={permanent ? PERMANENT_CLASS : undefined} {...modal} />
  );
}

function ConfirmVMDelete({
  body,
  confirmingLabel,
  confirmLabel,
  heading,
  modalSlug,
  onConfirm,
  permanent,
  vmQuery,
}: ConfirmDeleteProps & Required<Pick<ConfirmDeleteProps, 'vmQuery'>>) {
  const { isModalOpen } = useModal();
  const vms = useUnsavedWork(vmQuery, permanent && isModalOpen(modalSlug));
  const checking = permanent && !vms;

  return (
    <DialogModal className={permanent ? PERMANENT_CLASS : undefined} slug={modalSlug}>
      <DialogHeader showClose title={heading} />
      <DialogBody>
        <div className="confirmation-modal__body">
          {body}
          {checking && <p role="status">Checking for unsaved work…</p>}
          {permanent && vms && <UnsavedWorkAlert vms={vms} />}
        </div>
      </DialogBody>
      <DialogFooter>
        <DialogCancel />
        {checking ? (
          <Button disabled margin={false} size="medium">
            {confirmLabel}
          </Button>
        ) : (
          <DialogConfirm label={confirmLabel} loadingLabel={confirmingLabel} onClick={onConfirm} />
        )}
      </DialogFooter>
    </DialogModal>
  );
}
