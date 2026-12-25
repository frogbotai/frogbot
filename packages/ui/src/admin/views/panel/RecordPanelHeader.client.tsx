'use client';

import './RecordPanelHeader.css';

import {
  useAuth,
  useConfig,
  useDocumentInfo,
  useDocumentTitle,
  useField,
  useFormModified,
  useModal,
  useTranslation,
} from '@payloadcms/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { useChatPanelNav } from '../../../chat/panel/panel-nav.js';
import { DropdownMenuSeparator } from '../../../components/dropdown-menu.js';
import {
  SidePanelBar,
  SidePanelMenuItem,
  SidePanelMenuNote,
  SidePanelMenuProbe,
} from '../../../components/side-panel-bar.js';
import { useIsMobile } from '../../../hooks/use-mobile.js';
import CheckIcon from '../../../icons/icons/CheckIcon.js';
import CheckmarkCircleIcon from '../../../icons/icons/CheckmarkCircleIcon.js';
import EyeIcon from '../../../icons/icons/EyeIcon.js';
import { PanelIconButton } from '../../elements/PanelIconButton/index.client.js';
import { getUseAsDone } from '../records/state.js';
import { deleteModalSlug, DeleteRecord } from './DeleteRecord.client.js';
import { usePanelLayout } from './PanelConfig.client.js';
import { usePanelLivePreview } from './PanelLivePreview.client.js';
import { PanelSaveStatus } from './PanelSaveStatus.client.js';
import { useRecordPanel } from './RecordPanelProvider.client.js';
import { panelSaveMode } from './status.js';
import { useJoinParent } from './useJoinParent.js';
import { useOnline } from './useOnline.js';
import { useRecordActions } from './useRecordActions.js';

const baseClass = 'fb-record-panel-header';

type RecordPanelHeaderProps = { actions?: ReactNode; publish?: ReactNode };

function useTitleScrolledOut(ref: React.RefObject<HTMLElement | null>): boolean {
  const [scrolledOut, setScrolledOut] = useState(false);

  useEffect(() => {
    const header = ref.current;
    const body = header?.closest('.fb-record-panel')?.querySelector('.fb-record-panel__body');
    if (!header || !body) return;

    const update = () => {
      const title = body.querySelector('.fb-record-panel__layer .fb-record-panel-title');

      setScrolledOut(
        Boolean(title) &&
          title!.getBoundingClientRect().bottom <= header.getBoundingClientRect().bottom,
      );
    };

    update();
    body.addEventListener('scroll', update, { passive: true });

    return () => body.removeEventListener('scroll', update);
  }, [ref]);

  return scrolledOut;
}

function MarkComplete({
  busy,
  compact,
  onToggle,
  path,
}: {
  busy: boolean;
  compact: boolean;
  onToggle: (done: boolean) => void;
  path: string;
}) {
  const { hasSavePermission } = useDocumentInfo();
  const online = useOnline();
  const { setValue, value } = useField<boolean>({ path });
  const done = value === true;

  return (
    <button
      aria-label={done ? 'Completed' : 'Mark complete'}
      aria-pressed={done}
      className={[
        `${baseClass}__complete`,
        done && `${baseClass}__complete--done`,
        compact && `${baseClass}__complete--compact`,
      ]
        .filter(Boolean)
        .join(' ')}
      disabled={busy || !hasSavePermission || !online}
      onClick={() => {
        setValue(!done);
        onToggle(!done);
      }}
      title={done ? 'Completed' : 'Mark complete'}
      type="button"
    >
      <CheckIcon aria-hidden className={`${baseClass}__complete-check`} size={14} />
      <CheckmarkCircleIcon aria-hidden className={`${baseClass}__complete-icon`} size={18} />
      <span className={`${baseClass}__complete-label`}>{done ? 'Completed' : 'Mark complete'}</span>
    </button>
  );
}

/**
 * The panel's default header: the shared side panel bar, pinned to the top. A saved record of a
 * `useAsDone` collection leads with Mark complete, hidden while unsaved edits wait for Save
 * so it never saves them silently. It shrinks to a check circle once the
 * body's title scrolls under the bar; marking it complete offers Undo. The status slot shows Unsaved
 * and Save while a form without autosave has edits, else Saved for autosave, then the live preview
 * button when the collection has one and the record is saved (on a phone, an item in the ••• menu,
 * so the bar keeps its menu in view); while the preview is on, the bar shows the title. The ••• menu holds copy link, duplicate,
 * create new, the plugin `actions`, the saved time and delete, then, inside the chat's panel, the
 * other items opened in the chat. On the left, a back link when the record was opened from inside
 * the panel, sits under another through the collection's join to itself, or was drilled into in
 * the chat's panel, and the title once the body's title scrolls under the
 * bar. The view behind the panel already names the collection, so the bar never does. Delete moves
 * the record to the trash where the user may; otherwise it asks first and can't be undone.
 */
export function RecordPanelHeader({ actions, publish }: RecordPanelHeaderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const preview = usePanelLivePreview();
  const titleScrolledOut = useTitleScrolledOut(ref) || preview.on;
  const { i18n, t } = useTranslation();
  const { getEntityConfig } = useConfig();
  const { permissions } = useAuth();
  const panel = useRecordPanel();
  const chatNav = useChatPanelNav();
  const { back: chatBack, opened } = panel.embedded ? chatNav : {};
  const { openModal } = useModal();
  const modified = useFormModified();
  const [hasActions, setHasActions] = useState(false);
  const narrow = useIsMobile();
  const phone = narrow && !panel.embedded;
  const {
    collectionSlug = panel.collectionSlug,
    data,
    hasSavePermission,
    id,
    lastUpdateTime,
  } = useDocumentInfo();

  const { title } = useDocumentTitle();
  const layout = usePanelLayout();
  const titlePath = layout?.titlePath;
  const collectionConfig = getEntityConfig({ collectionSlug });
  const joinParent = useJoinParent(layout?.collectionConfig ?? collectionConfig);
  const useAsDone = getUseAsDone(collectionConfig);
  const record = useRecordActions(useAsDone);
  const { autosave } = panelSaveMode(collectionConfig);
  const online = useOnline();
  const unsaved = modified && !autosave && Boolean(hasSavePermission);

  const canCreate = Boolean(permissions?.collections?.[collectionSlug]?.create);
  const trash = Boolean(collectionConfig.trash);
  const isEditing = id !== undefined && id !== null && id !== '';

  const savedTime =
    lastUpdateTime || (typeof data?.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN);

  const savedAt =
    isEditing && Number.isFinite(savedTime) && savedTime > 0
      ? new Date(savedTime).toLocaleTimeString(i18n.language, {
          hour: 'numeric',
          minute: '2-digit',
        })
      : undefined;

  const canDuplicate = isEditing && canCreate && !collectionConfig.disableDuplicate;
  const canDelete = isEditing && record.deleteMode !== undefined;
  const hasMenu = phone || isEditing || canCreate || hasActions || Boolean(opened);

  const menu = hasMenu ? (
    <>
      {isEditing ? (
        <SidePanelMenuItem id="action-panel-copy-link" onSelect={() => void record.copyLink()}>
          Copy link
        </SidePanelMenuItem>
      ) : null}
      {canDuplicate ? (
        <SidePanelMenuItem
          disabled={!online}
          id="action-panel-duplicate"
          onSelect={() => panel.guard(() => void record.duplicate())}
        >
          {t('general:duplicate')}
        </SidePanelMenuItem>
      ) : null}
      {narrow && preview.available ? (
        <SidePanelMenuItem id="action-panel-live-preview" onSelect={preview.toggle}>
          {preview.on ? 'Show fields' : t('general:livePreview')}
        </SidePanelMenuItem>
      ) : null}
      {phone ? (
        <SidePanelMenuItem id="action-panel-expand" onSelect={panel.expand}>
          Open full page
        </SidePanelMenuItem>
      ) : null}
      {canCreate ? (
        <SidePanelMenuItem id="action-panel-create" onSelect={() => panel.create()}>
          {t('general:createNew')}
        </SidePanelMenuItem>
      ) : null}
      {hasActions ? (
        <>
          {isEditing || canCreate ? <DropdownMenuSeparator /> : null}
          {actions}
        </>
      ) : null}
      {savedAt ? <SidePanelMenuNote>Saved {savedAt}</SidePanelMenuNote> : null}
      {canDelete ? (
        <>
          {savedAt ? null : <DropdownMenuSeparator />}
          <SidePanelMenuItem
            danger
            disabled={!online}
            id="action-panel-delete"
            onSelect={() =>
              record.deleteMode === 'trash'
                ? void record.trash()
                : openModal(deleteModalSlug(collectionSlug))
            }
          >
            {t(
              trash && record.deleteMode === 'permanent'
                ? 'general:permanentlyDelete'
                : 'general:delete',
            )}
          </SidePanelMenuItem>
        </>
      ) : null}
      {opened ? (
        <>
          {isEditing || canCreate || hasActions ? <DropdownMenuSeparator /> : null}
          {opened}
        </>
      ) : null}
    </>
  ) : undefined;

  return (
    <div className={baseClass} ref={ref}>
      <SidePanelBar
        back={
          panel.parent
            ? { label: panel.parent.title || `#${panel.parent.id}`, onBack: panel.back }
            : joinParent
              ? { label: joinParent.title, onBack: () => panel.open(joinParent.id) }
              : chatBack
        }
        closeFirst={phone}
        lead={
          useAsDone && isEditing && (record.completing || !unsaved) ? (
            <MarkComplete
              busy={record.completing}
              compact={titleScrolledOut}
              onToggle={record.markDone}
              path={useAsDone}
            />
          ) : undefined
        }
        labels={{
          close: t('general:close'),
          expand: 'Open full page',
          more: t('general:moreOptions'),
        }}
        menu={menu}
        onClose={panel.close}
        onExpand={phone ? undefined : panel.expand}
        status={
          <>
            {record.completing ? null : (
              <PanelSaveStatus
                canSave={Boolean(hasSavePermission)}
                collectionConfig={collectionConfig}
                publish={publish}
                rootRef={ref}
              />
            )}
            {preview.available && !narrow ? (
              <PanelIconButton
                icon={<EyeIcon aria-hidden size={16} />}
                id="action-panel-live-preview"
                label={t('general:livePreview')}
                onClick={preview.toggle}
                pressed={preview.on}
              />
            ) : null}
          </>
        }
        title={title}
        titleInBody={Boolean(titlePath)}
        titleScrolledOut={titleScrolledOut}
      />
      {actions ? <SidePanelMenuProbe onRender={setHasActions}>{actions}</SidePanelMenuProbe> : null}
      {canDelete && record.deleteMode === 'permanent' ? (
        <DeleteRecord
          permanent={trash}
          onDeleted={() => {
            panel.notify({ id, type: 'deleted' });
            panel.reset();
          }}
        />
      ) : null}
    </div>
  );
}
