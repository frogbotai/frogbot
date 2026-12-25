'use client';

import './InlineAdd.css';

import { getTranslation } from '@payloadcms/translations';
import { useConfig, useLocale, useRouter, useTranslation } from '@payloadcms/ui';
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { createPortal } from 'react-dom';

import { GlowSpinner } from '../../../components/glow-spinner.js';
import { useChangeHold } from '../../../hooks/use-change-hold.js';
import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import { isEmptyValue } from '../../fields/kind.js';
import { serverMessage } from '../../utilities/serverMessage.js';
import { getPath, mergePaths, setPath } from '../cells.js';
import type { DeleteAccess } from '../deleteAccess.js';
import { resolveFieldAtPath } from '../fieldPath.js';
import { type InlineAddPick, InlineAddPicker } from '../inlineAdd/InlineAddPicker.client.js';
import { sentence, useTranslate } from '../notify.js';
import { useRecordPanel } from '../panel/RecordPanelProvider.client.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { headerAccessor } from './grid/grid.js';
import type { InlineAddSetup } from './inlineAddFields.js';
import { useTableSlot } from './tableSlot.js';

const baseClass = 'fb-list-add';

const TABLE = '.table:not(.table--drag-preview) table';

const LAYERS = '.fb-cell-popover, .react-datepicker, [role="dialog"], [data-sonner-toaster]';

type Draft = { data: Record<string, unknown>; error?: string; id: number; saved?: boolean };

type Columns = { lead: number; rest: number };

function readColumns(table: HTMLTableElement, titlePath: string): Columns {
  const cells = Array.from(table.tHead?.rows[0]?.cells ?? []);
  const title = cells.findIndex((cell) => headerAccessor(cell) === titlePath);
  const lead = Math.max(title, 0);

  return { lead, rest: Math.max(cells.length - lead, 1) };
}

function useTable(containerRef: RefObject<HTMLElement | null>, titlePath: string) {
  const [target, setTarget] = useState<{ columns: Columns; table: HTMLTableElement } | null>(null);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    const update = () => {
      const table = container.querySelector<HTMLTableElement>(TABLE);

      setTarget((current) => {
        if (!table) return null;

        const columns = readColumns(table, titlePath);

        return current?.table === table &&
          current.columns.lead === columns.lead &&
          current.columns.rest === columns.rest
          ? current
          : { columns, table };
      });
    };

    update();

    const observer = new MutationObserver(update);

    observer.observe(container, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, [containerRef, titlePath]);

  return target;
}

function AddInput({
  children,
  focus,
  label,
  onClose,
  onSubmit,
  onTitle,
  rowRef,
  title,
}: {
  children: ReactNode;
  focus: RefObject<boolean>;
  label: string;
  onClose: () => void;
  onSubmit: (title: string) => boolean;
  onTitle: (title: string) => void;
  rowRef: RefObject<HTMLTableRowElement | null>;
  title: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const titleRef = useRef(title);

  titleRef.current = title;

  useEffect(() => {
    if (!focus.current) return;

    input.current?.focus();
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [focus]);

  const submit = useCallback(() => {
    const value = titleRef.current.trim();

    if (!value) return false;
    if (!onSubmit(value)) return false;

    onTitle('');
    focus.current = true;
    input.current?.focus();

    return true;
  }, [focus, onSubmit, onTitle]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;

      if (!target || rowRef.current?.contains(target) || target.closest(LAYERS)) return;
      if (titleRef.current.trim()) submit();
      else onClose();
    };

    document.addEventListener('pointerdown', onPointerDown, true);

    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [onClose, rowRef, submit]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;

    if (event.key === 'Enter') {
      event.preventDefault();
      if (!submit() && !title.trim()) onClose();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (!title.trim() || submit()) onClose();
    } else if (event.key === 'Backspace' && !title) {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div className={`${baseClass}__open`}>
      <input
        aria-label={`New ${label} title`}
        className={`${baseClass}__input`}
        onChange={(event) => onTitle(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={`New ${label}`}
        ref={input}
        value={title}
      />
      {children}
    </div>
  );
}

/**
 * The "+ Add" row at the end of a list or a group, in a `<tfoot>` of its own after the table's
 * rows, so Payload's server-rendered rows, selection and keyboard grid stay as they are. Enter
 * saves the typed title with the filters' and the group's values and keeps the caret in a fresh
 * row; the saved row shows with a spinner until the refreshed rows hold it, and offers Undo. A
 * required field the row can't fill sends Enter to the create form, with the title kept. An empty
 * group opens its row without a click.
 */
export function InlineAddRows({
  autoOpen = false,
  collectionSlug,
  containerRef,
  openSignal = 0,
  deleteMode,
  setup,
}: {
  /** An empty, expanded group: the row starts open and stays. */
  autoOpen?: boolean;
  collectionSlug: string;
  /** Holds the table the row follows. */
  containerRef: RefObject<HTMLElement | null>;
  /**
   * How Undo removes a new record: `trash` moves it to the trash, `permanent` deletes it. Absent
   * when the user may do neither, so an add offers no Undo.
   */
  deleteMode: DeleteAccess['mode'];
  /** Bumped by the group header's "+ Add" to open the row and focus it. */
  openSignal?: number;
  setup: InlineAddSetup;
}) {
  const { config, getEntityConfig } = useConfig();
  const { i18n } = useTranslation();
  const t = useTranslate();
  const locale = useLocale();
  const router = useRouter();
  const panel = useRecordPanel();
  const undo = useUndoableChange();
  const labels = useRecordLabels();
  const target = useTable(containerRef, setup.titlePath);
  const [open, setOpen] = useState(autoOpen);
  const [title, setTitle] = useState('');

  useChangeHold(title !== '');
  const focus = useRef(!autoOpen);
  const [invalid, setInvalid] = useState(false);
  const [picks, setPicks] = useState<Record<string, InlineAddPick>>({});
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [refreshing, startRefresh] = useTransition();
  const queue = useRef<Promise<void>>(Promise.resolve());
  const nextId = useRef(0);
  const seen = useRef(false);
  const rowRef = useRef<HTMLTableRowElement>(null);
  const collection = getEntityConfig({ collectionSlug });
  const label = getTranslation(collection?.labels?.singular ?? collectionSlug, i18n).toLowerCase();
  const drafted = Boolean(collection?.versions?.drafts);

  useEffect(() => {
    if (!openSignal) return;
    focus.current = true;
    setOpen(true);
  }, [openSignal]);

  useEffect(() => {
    if (refreshing) {
      seen.current = true;

      return;
    }

    if (!seen.current) return;
    seen.current = false;
    setDrafts((current) => current.filter((draft) => !draft.saved));
  }, [refreshing]);

  const patch = (id: number, value: Partial<Draft>) =>
    setDrafts((current) =>
      current.map((draft) => (draft.id === id ? { ...draft, ...value } : draft)),
    );

  const save = (draft: Draft) => {
    queue.current = queue.current.then(async () => {
      const params = new URLSearchParams({ depth: '0' });

      if (locale?.code) params.set('locale', locale.code);
      if (drafted) params.set('draft', 'true');

      try {
        const response = await fetch(`${config.routes.api}/${collectionSlug}?${params}`, {
          body: JSON.stringify(drafted ? { ...draft.data, _status: 'draft' } : draft.data),
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          method: 'POST',
        });

        const body = (await response.json().catch(() => ({}))) as {
          doc?: { id: number | string };
        };

        if (!response.ok || !body.doc) {
          throw new Error(serverMessage(body) ?? response.statusText);
        }

        const { id } = body.doc;

        patch(draft.id, { saved: true });
        startRefresh(() => router.refresh());

        if (!deleteMode) return;

        undo.offer({
          changes: [
            undo.remove({
              collectionSlug,
              id,
              onReverted: () => startRefresh(() => router.refresh()),
              trash: deleteMode === 'trash',
            }),
          ],
          kind: 'added',
          label: (count) => {
            const { plural, singular } = labels(collectionSlug);

            return count > 1
              ? t('frogbot:toastAddedMany', { count, objects: plural })
              : sentence(t('frogbot:toastAdded', { object: singular }));
          },
          view: `list:${collectionSlug}`,
        });
      } catch (error) {
        patch(draft.id, {
          error: error instanceof Error && error.message ? error.message : "Couldn't save",
        });
      }
    });
  };

  const close = () => {
    setInvalid(false);
    setOpen(autoOpen);
    if (!autoOpen) setPicks({});
  };

  const submit = (title: string) => {
    const data = mergePaths(
      setup.data,
      ...setup.pickers.map((path) => setPath(path, picks[path]?.value ?? null)),
      setPath(setup.titlePath, title),
    );

    if (setup.form) {
      close();
      panel.create(data);

      return true;
    }

    if (setup.pickers.some((path) => isEmptyValue(picks[path]?.value))) {
      setInvalid(true);
      rowRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();

      return false;
    }

    setInvalid(false);
    nextId.current += 1;

    const draft: Draft = { data, id: nextId.current };

    setDrafts((current) => [...current, draft]);
    save(draft);

    return true;
  };

  const { columns, table } = target ?? { columns: { lead: 0, rest: 1 }, table: null };
  const slot = useTableSlot(table, 'add', baseClass);
  const lead = columns.lead ? (
    <td aria-hidden className={`${baseClass}__lead`} colSpan={columns.lead} />
  ) : null;

  const rows = (
    <>
      {drafts.map((draft) => (
        <tr
          className={`${baseClass}__draft`}
          data-error={draft.error ? '' : undefined}
          key={draft.id}
        >
          {lead ?? <td aria-hidden className={`${baseClass}__lead`} />}
          <td colSpan={columns.rest}>
            <div className={`${baseClass}__cell`}>
              {draft.error ? null : (
                <GlowSpinner delay={200} label="Saving" role="status" size={12} />
              )}
              <span className={`${baseClass}__title`}>
                {String(getPath(draft.data, setup.titlePath) ?? '')}
              </span>
              {draft.error ? (
                <span className={`${baseClass}__error`} role="alert">
                  {draft.error}
                  <button
                    className={`${baseClass}__action fb-slide-up-1`}
                    onClick={() => {
                      patch(draft.id, { error: undefined });
                      save(draft);
                    }}
                    type="button"
                  >
                    Retry
                  </button>
                  <button
                    className={`${baseClass}__action fb-slide-up-1`}
                    onClick={() =>
                      setDrafts((current) => current.filter((item) => item.id !== draft.id))
                    }
                    type="button"
                  >
                    Discard
                  </button>
                </span>
              ) : null}
            </div>
          </td>
        </tr>
      ))}
      <tr className={`${baseClass}__row`} data-open={open ? '' : undefined} ref={rowRef}>
        {lead}
        <td colSpan={columns.rest}>
          {open ? (
            <AddInput
              focus={focus}
              label={label}
              onClose={close}
              onSubmit={submit}
              onTitle={setTitle}
              rowRef={rowRef}
              title={title}
            >
              {setup.pickers.map((path) => {
                const field = resolveFieldAtPath(collection?.fields ?? [], path)?.field;

                return field ? (
                  <InlineAddPicker
                    field={field}
                    invalid={invalid}
                    key={path}
                    onPick={(pick) => setPicks((current) => ({ ...current, [path]: pick }))}
                    path={path}
                    pick={picks[path]}
                  />
                ) : null;
              })}
            </AddInput>
          ) : (
            <button
              className={`${baseClass}__button fb-slide-right-1`}
              onClick={() => {
                focus.current = true;
                setOpen(true);
              }}
              type="button"
            >
              <PlusSignIcon aria-hidden size={16} />
              Add {label}
            </button>
          )}
        </td>
      </tr>
    </>
  );

  if (slot) return createPortal(rows, slot);
  if (table || !autoOpen) return null;

  return (
    <div className={`${baseClass}__standalone`}>
      <table>
        <tfoot className={baseClass}>{rows}</tfoot>
      </table>
    </div>
  );
}
