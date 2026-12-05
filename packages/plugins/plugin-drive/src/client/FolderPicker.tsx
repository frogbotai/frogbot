'use client';

import './styles.css';

import {
  Breadcrumb,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@frogbotai/ui';
import { ChevronRightIcon, FolderIcon } from '@frogbotai/ui/icons';
import { type ReactNode, useEffect, useState } from 'react';

import type { DriveBrowseResult, DriveItem } from '../types.js';
import type { DriveAdapter } from './adapter.js';

export type FolderPickerProps = {
  adapter: DriveAdapter;
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  /** The button that picks the folder shown, such as `Move here` or `Save here`. */
  confirmLabel: string;
  /** Folders that can't be picked or opened, such as the ones being moved. */
  exclude?: readonly DriveItem[];
  onPick: (folder: string | null) => void | Promise<void>;
  onOpenChange: (open: boolean) => void;
};

/** A dialog that walks My Drive's folders and picks one, or the root. */
export function FolderPicker({
  adapter,
  confirmLabel,
  description,
  exclude = [],
  onOpenChange,
  onPick,
  open,
  title,
}: FolderPickerProps) {
  const [folder, setFolder] = useState<string>();
  const [listing, setListing] = useState<{ folder?: string; result: DriveBrowseResult }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();

    adapter.browse({ folder, sort: 'name' }, controller.signal).then(
      (result) => {
        setError(undefined);
        setListing({ folder, result });
      },
      (failed: unknown) => {
        if (!controller.signal.aborted) {
          setError(failed instanceof Error ? failed.message : 'Folders could not be loaded.');
        }
      },
    );

    return () => controller.abort();
  }, [adapter, folder, open]);

  const excluded = new Set(
    exclude.filter(({ kind }) => kind === 'folder').map(({ id }) => String(id)),
  );

  const current = listing?.folder === folder ? listing?.result : undefined;
  const folders = (current?.items ?? []).filter(
    (item) => item.kind === 'folder' && !excluded.has(String(item.id)),
  );

  const crumbs = [
    { key: 'root', label: 'My Drive', title: 'My Drive', onSelect: () => setFolder(undefined) },
    ...(current?.breadcrumb ?? []).map((crumb) => ({
      key: String(crumb.id),
      label: crumb.name,
      title: crumb.name,
      onSelect: () => setFolder(String(crumb.id)),
    })),
  ];

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) setFolder(undefined);

        onOpenChange(next);
      }}
      open={open}
    >
      <DialogContent className="fb-drive-picker">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <Breadcrumb items={crumbs} />
        <ul aria-label="Folders" className="fb-drive-picker__list">
          {error ? <li className="fb-drive-picker__empty">{error}</li> : null}
          {!error && current && folders.length === 0 ? (
            <li className="fb-drive-picker__empty">No folders here.</li>
          ) : null}
          {folders.map((item) => (
            <li key={String(item.id)}>
              <button
                className="fb-drive-picker__folder fb-slide-right-1"
                onClick={() => setFolder(String(item.id))}
                type="button"
              >
                <FolderIcon aria-hidden />
                <span>{item.name}</span>
                <ChevronRightIcon aria-hidden className="fb-drive-picker__chevron" />
              </button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} variant="outline">
            Cancel
          </Button>
          <Button
            disabled={busy || !current}
            onClick={() => {
              setBusy(true);

              void Promise.resolve(onPick(folder ?? null)).finally(() => {
                setBusy(false);
                setFolder(undefined);
              });
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
