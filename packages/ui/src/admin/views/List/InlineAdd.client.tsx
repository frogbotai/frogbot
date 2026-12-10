'use client';

import './InlineAdd.css';

import { getTranslation } from '@payloadcms/translations';
import {
  Form,
  OperationProvider,
  useConfig,
  useForm,
  useLocale,
  useRouter,
  useTranslation,
} from '@payloadcms/ui';
import type { ClientField, FormState } from 'payload';
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react';
import { createPortal } from 'react-dom';

import PlusSignIcon from '../../../icons/icons/PlusSignIcon.js';
import { getPath, setPath } from '../cells.js';
import { sentence, type Translate } from '../notify.js';
import { useRecordPanel } from '../panel/RecordPanelProvider.client.js';
import { useRecordLabels } from '../records/recordLabels.js';
import { mergePatch } from '../records/saveQueue.js';
import { useUndoableChange } from '../undo/useUndoableChange.js';
import { resolveFieldAtPath } from './cellEdit/fieldPath.js';
import { headerAccessor } from './grid/grid.js';
import type { InlineAddSetup } from './inlineAddFields.js';
import { InlineAddPicker } from './InlineAddPicker.client.js';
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

function useGhostRows(table: HTMLTableElement | null, enabled: boolean) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!table || !enabled) {
      setCount(0);

      return;
    }

    const measure = () => {
      const row = table.tBodies[0]?.rows[0]?.getBoundingClientRect().height || 36;
      const room = window.innerHeight - table.getBoundingClientRect().bottom - row;

      setCount(Math.max(0, Math.min(3, Math.floor(room / row))));
    };

    measure();
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, [enabled, table]);

  return count;
}

function pickerState(setup: InlineAddSetup): FormState {
  return Object.fromEntries(
    setup.pickers.map((path) => {
      const value = getPath(setup.data, path) ?? null;

      return [path, { initialValue: value, passesCondition: true, valid: true, value }];
    }),
  );
}

function AddInput({
  fields,
  focus,
  invalid,
  label,
  onClose,
  onSubmit,
  onTitle,
  rowRef,
  setup,
  title,
}: {
  fields: Record<string, ClientField>;
  focus: RefObject<boolean>;
  invalid: boolean;
  label: string;
  onClose: () => void;
  onSubmit: (title: string, picks: Record<string, unknown>) => boolean;
  onTitle: (title: string) => void;
  rowRef: RefObject<HTMLTableRowElement | null>;
  setup: InlineAddSetup;
  title: string;
}) {
  const { getData } = useForm();
  const setTitle = onTitle;
  const input = useRef<HTMLInputElement>(null);
  const titleRef = useRef(title);

  titleRef.current = title;

  useEffect(() => {
    if (!focus.current) return;

    input.current?.focus();
    input.current?.scrollIntoView({ block: 'nearest' });
  }, [focus]);

  const picks = useCallback(
    () =>
      setup.pickers.reduce<Record<string, unknown>>(
        (data, path) => mergePatch(data, setPath(path, getPath(getData(), path) ?? null)),
        {},
      ),
    [getData, setup.pickers],
  );

  const submit = useCallback(() => {
    const value = titleRef.current.trim();

    if (!value) return false;
    if (!onSubmit(value, picks())) return false;

    setTitle('');
    focus.current = true;
    input.current?.focus();

    return true;
  }, [focus, onSubmit, picks, setTitle]);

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
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={`New ${label}`}
        ref={input}
        value={title}
      />
      {setup.pickers.map((path) =>
        fields[path] ? (
          <InlineAddPicker field={fields[path]} invalid={invalid} key={path} path={path} />
        ) : null,
      )}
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
  ghost = false,
  openSignal = 0,
  setup,
}: {
  /** An empty, expanded group: the row starts open and stays. */
  autoOpen?: boolean;
  collectionSlug: string;
  /** Holds the table the row follows. */
  containerRef: RefObject<HTMLElement | null>;
  /** Draws up to three empty rows below a short list that start the add on click. */
  ghost?: boolean;
  /** Bumped by the group header's "+ Add" to open the row and focus it. */
  openSignal?: number;
  setup: InlineAddSetup;
}) {
  const { config, getEntityConfig } = useConfig();
  const { i18n } = useTranslation();
  const t = i18n.t as Translate;
  const locale = useLocale();
  const router = useRouter();
  const panel = useRecordPanel();
  const undo = useUndoableChange();
  const labels = useRecordLabels();
  const target = useTable(containerRef, setup.titlePath);
  const ghosts = useGhostRows(target?.table ?? null, ghost);
  const [open, setOpen] = useState(autoOpen);
  const [title, setTitle] = useState('');
  const focus = useRef(!autoOpen);
  const [invalid, setInvalid] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [refreshing, startRefresh] = useTransition();
  const queue = useRef<Promise<void>>(Promise.resolve());
  const nextId = useRef(0);
  const seen = useRef(false);
  const rowRef = useRef<HTMLTableRowElement>(null);
  const collection = getEntityConfig({ collectionSlug });
  const label = getTranslation(collection?.labels?.singular ?? collectionSlug, i18n).toLowerCase();
  const drafted = Boolean(collection?.versions?.drafts);

  const fields = Object.fromEntries(
    setup.pickers.flatMap((path) => {
      const found = resolveFieldAtPath<ClientField>(collection?.fields ?? [], path)?.field;

      return found ? [[path, found]] : [];
    }),
  );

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
          errors?: { message?: string }[];
          message?: string;
        };

        if (!response.ok || !body.doc) {
          throw new Error(body.errors?.[0]?.message ?? body.message ?? response.statusText);
        }

        const { id } = body.doc;

        patch(draft.id, { saved: true });
        startRefresh(() => router.refresh());

        undo.offer({
          changes: [
            undo.remove({
              collectionSlug,
              id,
              onReverted: () => startRefresh(() => router.refresh()),
              trash: Boolean(collection?.trash),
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

  const submit = (title: string, picks: Record<string, unknown>) => {
    const data = mergePatch(mergePatch(setup.data, picks), setPath(setup.titlePath, title));

    if (setup.form) {
      setOpen(autoOpen);
      panel.create(data);

      return true;
    }

    if (setup.pickers.some((path) => [null, undefined, ''].includes(getPath(data, path) as null))) {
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
                <span aria-label="Saving" className={`${baseClass}__spinner`} role="status" />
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
            <OperationProvider operation="create">
              <Form initialState={pickerState(setup)}>
                <AddInput
                  fields={fields}
                  focus={focus}
                  invalid={invalid}
                  label={label}
                  onClose={() => {
                    setInvalid(false);
                    setOpen(autoOpen);
                  }}
                  onSubmit={submit}
                  onTitle={setTitle}
                  rowRef={rowRef}
                  setup={setup}
                  title={title}
                />
              </Form>
            </OperationProvider>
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
      {Array.from({ length: open ? 0 : ghosts }, (_, index) => (
        <tr
          aria-hidden
          className={`${baseClass}__ghost`}
          key={`ghost-${index}`}
          onClick={() => {
            focus.current = true;
            setOpen(true);
          }}
        >
          {lead ?? <td />}
          <td colSpan={columns.rest} />
        </tr>
      ))}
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
