'use client';

import { getTranslation } from '@payloadcms/translations';
import {
  ConfirmationModal,
  useAuth,
  useConfig,
  useDocumentInfo,
  useDocumentTitle,
  useField,
  useForm,
  useFormModified,
  useModal,
  useTranslation,
} from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { useChatPanelNav } from '../../../chat/panel/panel-nav.js';
import { DropdownMenuSeparator } from '../../../components/dropdown-menu.js';
import {
  SidePanelBar,
  SidePanelMenuItem,
  SidePanelMenuNote,
  SidePanelMenuProbe,
} from '../../../components/side-panel-bar.js';
import CheckIcon from '../../../icons/icons/CheckIcon.js';
import CheckmarkCircleIcon from '../../../icons/icons/CheckmarkCircleIcon.js';
import EyeIcon from '../../../icons/icons/EyeIcon.js';
import { PanelIconButton } from '../../elements/PanelIconButton/index.client.js';
import { setPath } from '../cells.js';
import { sentence, type Translate, useNotify } from '../notify.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { type SavedDoc, useSaveRecord } from '../records/saveRecord.js';
import { SaveRecordError } from '../records/saveRecordError.js';
import { getUseAsDone } from '../records/state.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { usePanelLayout } from './PanelConfig.client.js';
import { usePanelLivePreview } from './PanelLivePreview.client.js';
import { PanelSaveStatus } from './PanelSaveStatus.client.js';
import { useRecordPanel } from './RecordPanelProvider.client.js';
import { useSaveDraft } from './saveDraft.js';
import { panelSaveMode } from './status.js';
import { useJoinParent } from './useJoinParent.js';
import { useOnline } from './useOnline.js';
import { usePhone } from './usePhone.js';

const baseClass = 'fb-record-panel-header';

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

function Emphasized({ text }: { text: string }) {
  const [before, rest = ''] = text.split('<1>');
  const [strong, after = ''] = rest.split('</1>');

  return (
    <p>
      {before}
      <strong>{strong}</strong>
      {after}
    </p>
  );
}

function deleteModalSlug(collectionSlug: string | undefined): string {
  return `fb-record-panel-delete-${collectionSlug}`;
}

function DeleteRecord({ onDeleted }: { onDeleted: () => void }) {
  const { i18n, t } = useTranslation();
  const { config, getEntityConfig } = useConfig();
  const { closeModal } = useModal();
  const notify = useNotify();
  const labels = useRecordLabels();
  const { collectionSlug = '', id } = useDocumentInfo();
  const { title } = useDocumentTitle();
  const collectionConfig = getEntityConfig({ collectionSlug });
  const modalSlug = deleteModalSlug(collectionSlug);
  const label = getTranslation(collectionConfig.labels.singular, i18n);

  const confirm = async () => {
    const response = await fetch(
      formatAdminURL({
        apiRoute: config.routes.api,
        path: `/${collectionSlug}/${encodeURIComponent(String(id))}`,
      }),
      { credentials: 'include', method: 'DELETE' },
    );

    closeModal(modalSlug);

    if (!response.ok) {
      notify.error(
        new SaveRecordError(
          response.statusText,
          response.status,
          await response.json().catch(() => undefined),
        ),
        { fallback: t('error:deletingTitle', { title }), object: labels(collectionSlug).singular },
      );

      return;
    }

    notify.success('frogbot:toastDeleted', { object: labels(collectionSlug).singular });
    onDeleted();
  };

  return (
    <ConfirmationModal
      body={<Emphasized text={t('general:aboutToDelete', { label, title: title || String(id) })} />}
      confirmLabel={t('general:delete')}
      heading={t('general:confirmDeletion')}
      modalSlug={modalSlug}
      onConfirm={confirm}
    />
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
 * bar. The view behind the panel already names the collection, so the bar never does. Where the
 * collection has trash, delete closes the panel at once and offers Undo, which restores the
 * record and reopens it; without trash, delete asks first and can't be undone. Duplicate offers Undo too, which
 * removes the copy and returns to the original.
 */
export function RecordPanelHeader({ actions }: { actions?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const preview = usePanelLivePreview();
  const titleScrolledOut = useTitleScrolledOut(ref) || preview.on;
  const { i18n, t } = useTranslation();
  const { config, getEntityConfig } = useConfig();
  const { permissions } = useAuth();
  const panel = useRecordPanel();
  const chatNav = useChatPanelNav();
  const { back: chatBack, opened } = panel.embedded ? chatNav : {};
  const { openModal } = useModal();
  const modified = useFormModified();
  const { submit } = useForm();
  const saveDraft = useSaveDraft();
  const notify = useNotify();
  const labels = useRecordLabels();
  const saveRecord = useSaveRecord();
  const undo = useUndoableChange();
  const [completing, setCompleting] = useState<'idle' | 'pending' | 'saving'>('idle');
  const completed = useRef(false);
  const [hasActions, setHasActions] = useState(false);
  const narrow = usePhone();
  const phone = narrow && !panel.embedded;
  const {
    collectionSlug = panel.collectionSlug,
    data,
    hasDeletePermission,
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
  const saveMode = panelSaveMode(collectionConfig);
  const online = useOnline();
  const unsaved = modified && !saveMode.autosave && Boolean(hasSavePermission);

  const canCreate = Boolean(permissions?.collections?.[collectionSlug]?.create);
  const trash = Boolean(collectionConfig.trash);
  const tr = i18n.t as Translate;
  const isEditing = id !== undefined && id !== null && id !== '';

  useEffect(() => {
    if (completing !== 'pending') return;
    setCompleting('saving');

    const saved = saveMode.drafts
      ? saveDraft({ autosave: saveMode.autosave })
      : Promise.resolve(submit({ disableSuccessStatus: true })).then((result) =>
          Boolean(result?.res.ok),
        );

    void saved
      .then((ok) => {
        if (completed.current && ok) offerUndoComplete.current();
      })
      .finally(() => setCompleting('idle'));
  }, [completing, saveDraft, saveMode.autosave, saveMode.drafts, submit]);

  const undoLabel = (kind: 'completed' | 'deleted' | 'duplicated') => (count: number) => {
    const { plural: objects, singular } = labels(collectionSlug);

    if (count > 1) {
      return tr(
        kind === 'duplicated'
          ? 'frogbot:toastAddedMany'
          : `frogbot:toast${kind === 'completed' ? 'Completed' : 'Deleted'}Many`,
        { count, objects },
      );
    }

    const key = {
      completed: 'toastCompleted',
      deleted: 'toastDeleted',
      duplicated: 'toastDuplicated',
    }[kind];

    return sentence(tr(`frogbot:${key}`, { object: singular }));
  };

  const restored = (doc: SavedDoc) => panel.notify({ doc, operation: 'update', type: 'saved' });

  const offerUndoComplete = useRef(() => {});

  offerUndoComplete.current = () => {
    if (!useAsDone || !isEditing) return;

    const recordId = id;

    undo.offer({
      changes: [
        undo.record({
          before: setPath(useAsDone, false),
          collectionSlug,
          id: recordId,
          onReverted: (doc) => {
            restored(doc);
            panel.reload(recordId);
          },
          ...(saveMode.drafts
            ? {
                save: {
                  extraQuery: { draft: true, ...(saveMode.autosave ? { autosave: true } : {}) },
                },
              }
            : {}),
        }),
      ],
      kind: 'completed',
      label: undoLabel('completed'),
      view: `done:${collectionSlug}`,
    });
  };

  const trashRecord = async () => {
    if (!isEditing) return;

    const recordId = id;

    try {
      await saveRecord({
        collectionSlug,
        id: recordId,
        patch: { deletedAt: new Date().toISOString() },
        retry: () => void trashRecord(),
      });
    } catch {
      return;
    }

    panel.notify({ id: recordId, type: 'deleted' });
    panel.reset();

    undo.offer({
      changes: [
        undo.record({
          before: { deletedAt: null },
          collectionSlug,
          id: recordId,
          onReverted: restored,
          save: { extraQuery: { trash: true } },
        }),
      ],
      kind: 'deleted',
      label: undoLabel('deleted'),
      onUndone: () => panel.open(recordId),
      view: `panel:${collectionSlug}`,
    });
  };

  const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('record', panel.recordParam(id ?? ''));

    try {
      await navigator.clipboard.writeText(url.toString());
      notify.success('frogbot:toastLinkCopied');
    } catch {
      notify.error(tr('frogbot:toastCouldNotCopy'));
    }
  };

  const duplicate = async () => {
    if (!isEditing) return;

    const original = id;
    const object = labels(collectionSlug).singular;
    let copy: { id: number | string } | undefined;

    try {
      const response = await fetch(
        formatAdminURL({
          apiRoute: config.routes.api,
          path: `/${collectionSlug}/${encodeURIComponent(String(original))}/duplicate?depth=1`,
        }),
        { credentials: 'include', headers: { 'Content-Type': 'application/json' }, method: 'POST' },
      );

      const result = (await response.json().catch(() => ({}))) as {
        doc?: { id: number | string };
      };

      if (!response.ok) throw new SaveRecordError(response.statusText, response.status, result);
      if (!result.doc) throw new Error(tr('frogbot:toastCouldNotAdd', { object }));

      copy = result.doc;
    } catch (error) {
      notify.error(error, {
        fallback: tr('frogbot:toastCouldNotAdd', { object }),
        object,
        retry: () => void duplicate(),
      });

      return;
    }

    const copyId = copy.id;

    panel.notify({ doc: copy, operation: 'create', type: 'saved' });
    panel.switchTo(copyId);

    undo.offer({
      changes: [
        undo.remove({
          collectionSlug,
          id: copyId,
          onReverted: () => {
            panel.notify({ id: copyId, type: 'deleted' });
            panel.guard(() => panel.switchTo(original, { from: copyId }), copyId);
          },
          trash,
        }),
      ],
      kind: 'duplicated',
      label: undoLabel('duplicated'),
      view: `panel:${collectionSlug}`,
    });
  };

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
  const canDelete = isEditing && Boolean(hasDeletePermission);
  const hasMenu = phone || isEditing || canCreate || hasActions || Boolean(opened);

  const menu = hasMenu ? (
    <>
      {isEditing ? (
        <SidePanelMenuItem id="action-panel-copy-link" onSelect={() => void copyLink()}>
          Copy link
        </SidePanelMenuItem>
      ) : null}
      {canDuplicate ? (
        <SidePanelMenuItem
          disabled={!online}
          id="action-panel-duplicate"
          onSelect={() => panel.guard(() => void duplicate())}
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
              trash ? void trashRecord() : openModal(deleteModalSlug(collectionSlug))
            }
          >
            {t('general:delete')}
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
          useAsDone && isEditing && (completing !== 'idle' || !unsaved) ? (
            <MarkComplete
              busy={completing !== 'idle'}
              compact={titleScrolledOut}
              onToggle={(done) => {
                completed.current = done;
                setCompleting('pending');
              }}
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
            {completing === 'idle' ? (
              <PanelSaveStatus
                canSave={Boolean(hasSavePermission)}
                collectionConfig={collectionConfig}
                rootRef={ref}
              />
            ) : null}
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
      {canDelete && !trash ? (
        <DeleteRecord
          onDeleted={() => {
            panel.notify({ id, type: 'deleted' });
            panel.reset();
          }}
        />
      ) : null}
    </div>
  );
}
