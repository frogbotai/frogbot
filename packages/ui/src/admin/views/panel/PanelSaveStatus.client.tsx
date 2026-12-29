'use client';

import {
  Button,
  useDocumentInfo,
  useForm,
  useFormBackgroundProcessing,
  useFormModified,
  useFormProcessing,
  useTranslation,
} from '@payloadcms/ui';
import type { ClientCollectionConfig } from 'payload';
import type { MouseEvent, ReactNode, RefObject } from 'react';

import { useDelayedFlag } from '../../../hooks/use-delayed-flag.js';
import { HeaderCopy } from './HeaderCopy.client.js';
import { type PanelSaveButton, panelSaveMode, recordPanelStatus } from './status.js';
import { useOnline } from './useOnline.js';

const baseClass = 'fb-record-panel-header';

const SAVE_IDS: Record<PanelSaveButton, string> = {
  publish: '#action-save',
  save: '#action-save',
  saveDraft: '#action-save-draft',
};

const SAVING_DELAY = 300;

function PrimaryAction({ children }: { children: ReactNode }) {
  const { submit } = useForm();

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const button = (event.target as Element).closest('button');

    if (event.defaultPrevented || !button || button.type !== 'submit' || button.form) return;
    if (button.disabled || !event.currentTarget.contains(button)) return;

    void submit();
  };

  return (
    <div className={`${baseClass}__primary`} onClick={onClick} role="presentation">
      <HeaderCopy>{children}</HeaderCopy>
    </div>
  );
}

function saveHint(label: string): string {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return `${label} (${mac ? '⌘S' : 'Ctrl+S'})`;
}

/**
 * The header's status slot: the save buttons of the collection's save mode, as Payload's edit
 * view has them, with an Unsaved, Saving… or Saved marker and Payload's Draft or Changed tag.
 * Each button clicks the edit view's own hidden button, so Payload keeps validation, hooks and
 * Cmd/Ctrl-S. Offline, the buttons are disabled. The collection's `edit.PublishButton`, when it
 * has one, renders in Publish's place, and then owns the version status, so the Draft or Changed
 * tag is left out. As on the edit page, neither shows on a trashed record or while another user
 * holds the lock (the form is disabled).
 */
export function PanelSaveStatus({
  canSave,
  collectionConfig,
  publish,
  rootRef,
}: {
  canSave: boolean;
  collectionConfig: ClientCollectionConfig;
  /** The collection's `edit.PublishButton`, rendered on the server. */
  publish?: ReactNode;
  rootRef: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const { disabled: readOnly } = useForm();
  const modified = useFormModified();
  const processing = useFormProcessing();
  const backgroundProcessing = useFormBackgroundProcessing();
  const online = useOnline();
  const {
    hasPublishedDoc,
    hasPublishPermission,
    id,
    isTrashed,
    unpublishedVersionCount = 0,
  } = useDocumentInfo();

  const saveMode = panelSaveMode(collectionConfig);
  const editing = id !== undefined && id !== null && id !== '';
  const saving = useDelayedFlag(
    processing || backgroundProcessing || (saveMode.autosave && modified && online),
    SAVING_DELAY,
  );

  const status = recordPanelStatus({
    ...saveMode,
    canSave,
    editing,
    modified,
    offline: !online,
    saving,
    versionStatus: !hasPublishedDoc
      ? 'draft'
      : unpublishedVersionCount > 0
        ? 'changed'
        : 'published',
  });

  const buttons = status.buttons.filter(
    (button) => button !== 'publish' || !publish || (!readOnly && !isTrashed),
  );

  if (!status.marker && !buttons.length) return null;

  const canPublish =
    Boolean(hasPublishPermission) && (modified || unpublishedVersionCount > 0 || !hasPublishedDoc);

  const click = (button: PanelSaveButton) => {
    rootRef.current
      ?.closest('.fb-record-panel')
      ?.querySelector<HTMLButtonElement>(`.fb-record-panel__body form ${SAVE_IDS[button]}`)
      ?.click();
  };

  const labels: Record<PanelSaveButton, string> = {
    publish: t('version:publish'),
    save: t('general:save'),
    saveDraft: t('version:saveDraft'),
  };

  const disabled: Record<PanelSaveButton, boolean> = {
    publish: !canPublish,
    save: false,
    saveDraft: editing && !modified,
  };

  return (
    <>
      {status.marker ? (
        <span
          aria-live="polite"
          className={`${baseClass}__marker ${baseClass}__marker--${status.marker}`}
        >
          {{ saved: 'Saved', saving: 'Saving…', unsaved: 'Unsaved' }[status.marker]}
        </span>
      ) : null}
      {status.tag && !publish ? (
        <span className={`${baseClass}__tag`}>{t(`version:${status.tag}`)}</span>
      ) : null}
      {buttons.map((button) =>
        button === 'publish' && publish ? (
          <PrimaryAction key={button}>{publish}</PrimaryAction>
        ) : (
          <Button
            buttonStyle={button === 'saveDraft' ? 'secondary' : 'primary'}
            className={`${baseClass}__save ${baseClass}__save--${button}`}
            disabled={!online || disabled[button]}
            key={button}
            onClick={() => click(button)}
            size="medium"
            tooltip={saveHint(labels[button])}
          >
            {labels[button]}
          </Button>
        ),
      )}
    </>
  );
}
