'use client';

import './CellEditor.css';

import {
  DocumentInfoProvider,
  Form,
  OperationProvider,
  RenderFields,
  useAuth,
  useConfig,
  useForm,
  useFormInitializing,
  useFormModified,
  useLocale,
  useServerFunctions,
} from '@payloadcms/ui';
import type {
  ClientField,
  Data,
  FormState,
  SanitizedCollectionPermission,
  SanitizedFieldPermissions,
} from 'payload';
import { formatAdminURL, getDataFromFormState } from 'payload/shared';
import * as qs from 'qs-esm';
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useRecordDateField } from '../../../fields/RecordDate/useRecordDateField.client.js';
import { getPath, setPath } from '../../cells.js';
import { describeError, useNotify } from '../../notify.js';
import { useRecordLabels } from '../../records/recordLabels.js';
import { mergePatch } from '../../records/saveQueue.js';
import { SaveRecordError } from '../../records/saveRecordError.js';
import { CellPopover } from './CellPopover.client.js';

/** How an edit ended: cancelled, saved, or saved and moving to the next or previous cell. */
export type CellEditorDone = 'cancel' | 'next' | 'prev' | 'saved';

/** A saved cell: the record's values at the cell's paths before and after the save. */
export type CellEditorSaved = { after: Data; before: Data; id: string; path: string };

/** Why the open cell didn't save, shown under it; `retry` offers to send it again. */
export type CellEditorError = { message: string; retry?: boolean };

/** Lets the list save the open cell before something else takes over, such as another click. */
export type CellEditorHandle = { commit: () => Promise<boolean> };

export type CellEditorProps = {
  collectionSlug: string;
  field: ClientField;
  /** Filled with the editor's `commit` while it is open. */
  handleRef: RefObject<CellEditorHandle | null>;
  id: string;
  /** A printable key that started the edit; it replaces the value in a text input. */
  initialText?: string;
  /** Enter or Tab pressed before the editor was ready: it saves as soon as the value is in. */
  pendingDone?: Exclude<CellEditorDone, 'cancel'>;
  /** Select-all pressed before the editor was ready: the text input opens with its value selected. */
  selectAll?: boolean;
  /** Saved and waiting for the refreshed rows: shown read-only so the cell keeps its new value. */
  settling?: boolean;
  onDone: (done: CellEditorDone) => void;
  /** Called after a save, before `onDone`. */
  onSaved: (saved: CellEditorSaved) => void;
  parentPath: string;
  path: string;
  permissions: SanitizedCollectionPermission | undefined;
};

const baseClass = 'fb-cell-editor';

const FOCUSABLE =
  'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])';

const DATE_PICKER = '.react-datepicker__input-container';

const OPEN_MENUS = '.rs__menu, .react-datepicker-popper, .popup__content';

const TEXT_INPUT =
  'input:is([type="text"], [type="search"], [type="tel"], [type="url"], [type="email"], [type="number"]), input:not([type]), textarea';

function cellPaths(field: ClientField, path: string): string[] {
  return field.type === 'date' && field.timezone ? [path, `${path}_tz`] : [path];
}

function valuesAt(data: Data | undefined, paths: string[]): Data {
  return paths.reduce<Data>(
    (patch, path) => mergePatch(patch, setPath(path, data ? (getPath(data, path) ?? null) : null)),
    {},
  );
}

function pickPaths(state: FormState, paths: string[]): FormState {
  return Object.fromEntries(
    Object.entries(state).filter(([key]) =>
      paths.some((path) => key === path || key.startsWith(`${path}.`)),
    ),
  );
}

function fieldPermissionsAt(
  permissions: SanitizedCollectionPermission | undefined,
  parentPath: string,
): SanitizedFieldPermissions | Record<string, SanitizedFieldPermissions> {
  let fields: SanitizedCollectionPermission['fields'] | true | undefined = permissions?.fields;

  for (const name of parentPath ? parentPath.split('.') : []) {
    if (fields === true || fields === undefined) break;
    const step = fields[name];

    fields = step === true ? true : step?.fields;
  }

  return fields ?? true;
}

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const prototype =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function fieldError(state: FormState, paths: string[]): string | undefined {
  for (const path of paths) {
    const message = state[path]?.errorMessage;

    if (message) return message;
  }

  return undefined;
}

function CellEditorFields({
  action,
  drafts,
  error,
  field,
  handleRef,
  initialText,
  onDone,
  parentPath,
  paths,
  pendingDone,
  permissions,
  refusedRef,
  savedRef,
  selectAll,
  setError,
}: Pick<
  CellEditorProps,
  'field' | 'handleRef' | 'initialText' | 'onDone' | 'parentPath' | 'pendingDone' | 'selectAll'
> & {
  action: string;
  drafts: boolean;
  error?: CellEditorError;
  paths: string[];
  permissions: SanitizedFieldPermissions | Record<string, SanitizedFieldPermissions>;
  refusedRef: RefObject<boolean>;
  savedRef: RefObject<boolean>;
  setError: (error: CellEditorError | undefined) => void;
}) {
  const { getFields, setSubmitted, submit, validateForm } = useForm();
  const shown = useRecordDateField(field, paths[0] ?? '');
  const [cell, setCell] = useState<HTMLTableCellElement | null>(null);
  const modified = useFormModified();
  const rootRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef(selectAll);
  const pendingRef = useRef<Promise<boolean> | null>(null);
  const modifiedRef = useRef(modified);

  useEffect(() => {
    modifiedRef.current = modified;
    selectAllRef.current = selectAll;
  }, [modified, selectAll]);

  const commit = useCallback(() => {
    if (pendingRef.current) return pendingRef.current;
    if (!modifiedRef.current) return Promise.resolve(true);

    savedRef.current = false;

    const send = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setError({ message: 'Not saved — offline.', retry: true });

        return false;
      }

      if (!(await validateForm())) {
        setSubmitted(true);
        setError({ message: fieldError(getFields(), paths) ?? 'Check this value.' });

        return false;
      }

      refusedRef.current = false;

      const fields = getFields();
      const others = Object.keys(getDataFromFormState(fields, true)).map((key) => [key, undefined]);

      await submit({
        action,
        method: 'PATCH',
        overrides: {
          ...Object.fromEntries(others),
          ...getDataFromFormState(pickPaths(fields, paths), true),
          ...(drafts ? { _status: 'draft' } : {}),
        },
      });

      if (!savedRef.current && !refusedRef.current) {
        setError({ message: "Not saved — couldn't reach the server.", retry: true });
      }

      return savedRef.current;
    };

    pendingRef.current = send().finally(() => {
      pendingRef.current = null;
    });

    return pendingRef.current;
  }, [
    action,
    drafts,
    getFields,
    paths,
    refusedRef,
    savedRef,
    setError,
    setSubmitted,
    submit,
    validateForm,
  ]);

  useEffect(() => {
    if (!modified && !error) return;

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();

    window.addEventListener('beforeunload', warn);

    return () => window.removeEventListener('beforeunload', warn);
  }, [error, modified]);

  useEffect(() => {
    handleRef.current = { commit };

    return () => {
      if (handleRef.current?.commit === commit) handleRef.current = null;
    };
  }, [commit, handleRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const cell = root?.closest('td');

    if (!root || !cell) return;
    cell.toggleAttribute('data-cell-editing', true);
    setCell(cell);

    const focusField = () => {
      const target = root.querySelector<HTMLElement>(FOCUSABLE);

      if (!target) return false;
      target.focus();

      if (initialText && target.matches(TEXT_INPUT)) {
        typeInto(target as HTMLInputElement | HTMLTextAreaElement, initialText);
      } else if (selectAllRef.current && target.matches(TEXT_INPUT)) {
        (target as HTMLInputElement | HTMLTextAreaElement).select();
      } else if (target.closest('.rs__control')) {
        target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
      }

      return true;
    };

    const observer = new MutationObserver(() => {
      if (focusField()) observer.disconnect();
    });

    if (!focusField()) {
      observer.observe(root, { attributes: true, childList: true, subtree: true });
    }

    return () => {
      observer.disconnect();
      cell.removeAttribute('data-cell-editing');
      cell.removeAttribute('data-cell-error');
    };
  }, [initialText]);

  useEffect(() => {
    cell?.toggleAttribute('data-cell-error', Boolean(error));
  }, [cell, error]);

  const finish = useCallback(
    (done: CellEditorDone) => {
      void commit().then((saved) => {
        if (saved) onDone(done);
      });
    },
    [commit, onDone],
  );

  const queuedRef = useRef(pendingDone);

  useEffect(() => {
    if (pendingDone) queuedRef.current = pendingDone;
  }, [pendingDone]);

  useEffect(() => {
    const done = queuedRef.current;

    if (!done || (initialText && !modified)) return;
    queuedRef.current = undefined;
    finish(done);
  }, [finish, initialText, modified, pendingDone]);

  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const inPicker = (event.target as HTMLElement).closest(DATE_PICKER);

    if (event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      finish(event.shiftKey ? 'prev' : 'next');

      return;
    }

    if (event.key === 'Escape' && !document.querySelector(OPEN_MENUS)) {
      event.preventDefault();
      event.stopPropagation();
      onDone('cancel');

      return;
    }

    if (event.key !== 'Enter' || event.shiftKey || !inPicker) return;
    window.setTimeout(() => finish('saved'), 0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && (event.target as HTMLElement).closest(DATE_PICKER)) return;

    const inTextarea = (event.target as HTMLElement).matches('textarea');

    if (event.key === 'Enter' && !(inTextarea && event.shiftKey)) {
      event.preventDefault();
      finish('saved');
    }
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Keys bubble up from the field's own inputs, so their menus handle Enter and Esc first.
    <div
      className={`${baseClass}__fields`}
      onKeyDown={onKeyDown}
      onKeyDownCapture={onKeyDownCapture}
      ref={rootRef}
      role="group"
    >
      <RenderFields
        fields={[shown]}
        forceRender
        parentIndexPath=""
        parentPath={parentPath}
        parentSchemaPath={parentPath}
        permissions={permissions}
      />
      {error && cell ? (
        <CellPopover cell={cell} className="fb-cell-popover--error" role="alert">
          <span>{error.message}</span>
          {error.retry ? (
            <button
              className="fb-cell-popover__retry fb-slide-up-1"
              onClick={() => finish('saved')}
              type="button"
            >
              Retry
            </button>
          ) : null}
        </CellPopover>
      ) : null}
    </div>
  );
}

type PendingHandle = {
  ref: RefObject<CellEditorHandle | null>;
  ready: Promise<void>;
  settle: () => void;
};

function pendingHandle(): PendingHandle {
  let current: CellEditorHandle | null = null;
  let settle = () => {};

  const ready = new Promise<void>((resolve) => {
    settle = resolve;
  });

  const ref = {
    get current() {
      return current;
    },
    set current(handle: CellEditorHandle | null) {
      current = handle;
      if (handle) settle();
    },
  };

  return { ready, ref, settle };
}

function ReadyCellEditorFields(props: Parameters<typeof CellEditorFields>[0]) {
  return useFormInitializing() ? null : <CellEditorFields {...props} />;
}

/**
 * Edits one field of one record where it is shown, with the field's own `Field` component: a
 * Payload form for that field alone, built the way bulk edit builds its form, saved with one
 * `PATCH` so validation, hooks and access run as on the edit page. Drafts save as drafts.
 */
export function CellEditor({
  collectionSlug,
  field,
  handleRef,
  id,
  initialText,
  onDone,
  onSaved,
  pendingDone,
  parentPath,
  path,
  permissions,
  selectAll,
  settling = false,
}: CellEditorProps) {
  const { config, getEntityConfig } = useConfig();
  const { user } = useAuth();
  const locale = useLocale();
  const { getFormState } = useServerFunctions();
  const [loaded, setLoaded] = useState<{ data: Data; state: FormState }>();
  const savedRef = useRef(false);
  const [error, setError] = useState<CellEditorError>();
  const refusedRef = useRef(false);
  const notify = useNotify();
  const labels = useRecordLabels();
  const [fields] = useState(pendingHandle);
  const drafts = Boolean(getEntityConfig({ collectionSlug })?.versions?.drafts);
  const pathsKey = cellPaths(field, path).join('\n');
  const apiRoute = config.routes.api;

  const query = qs.stringify(
    { depth: 0, locale: locale?.code, ...(drafts ? { draft: true } : {}) },
    { addQueryPrefix: true },
  );

  const action = formatAdminURL({
    apiRoute,
    path: `/${collectionSlug}/${encodeURIComponent(id)}${query}`,
  });

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch(action, { credentials: 'include', signal: controller.signal });
        if (!response.ok) throw new Error(response.statusText);

        const data = (await response.json()) as Data;

        const { state } = await getFormState({
          collectionSlug,
          data,
          docPermissions: permissions,
          docPreferences: { fields: {} },
          id,
          operation: 'update',
          renderAllFields: true,
          schemaPath: collectionSlug,
          signal: controller.signal,
          skipValidation: true,
        });

        if (!controller.signal.aborted && state) setLoaded({ data, state });
      } catch {
        if (!controller.signal.aborted) onDone('cancel');
      }
    })();

    return () => controller.abort();
  }, [action, collectionSlug, getFormState, id, onDone, permissions]);

  const paths = useMemo(() => pathsKey.split('\n'), [pathsKey]);

  useEffect(() => {
    const handle: CellEditorHandle = {
      commit: async () => {
        await fields.ready;
        await new Promise((resolve) => setTimeout(resolve, 0));

        return fields.ref.current?.commit() ?? true;
      },
    };

    handleRef.current = handle;

    return () => {
      fields.settle();
      if (handleRef.current === handle) handleRef.current = null;
    };
  }, [fields, handleRef]);

  const before = loaded?.data;

  const handleResponse = useCallback(
    async (res: Response) => {
      const body: unknown = await res.json().catch(() => ({}));

      if (res.ok) {
        const doc = (body as { doc?: Data } | undefined)?.doc;

        savedRef.current = true;
        setError(undefined);
        onSaved({ after: valuesAt(doc, paths), before: valuesAt(before, paths), id, path });

        return;
      }

      refusedRef.current = true;

      setError({
        message: describeError(new SaveRecordError(res.statusText, res.status, body), {
          object: labels(collectionSlug).singular,
          online: true,
          t: notify.t,
        }),
      });
    },
    [before, collectionSlug, id, labels, notify.t, onSaved, path, paths],
  );

  if (!loaded) return null;

  return (
    <DocumentInfoProvider
      collectionSlug={collectionSlug}
      currentEditor={user!}
      docPermissions={permissions}
      hasPublishedDoc={false}
      id={id}
      initialData={loaded.data}
      isLocked={false}
      lastUpdateTime={0}
      mostRecentVersionIsAutosaved={false}
      unpublishedVersionCount={0}
      versionCount={0}
    >
      <OperationProvider operation="update">
        <Form
          className={settling ? `${baseClass} ${baseClass}--settling` : baseClass}
          disableSuccessStatus
          handleResponse={handleResponse}
          initialState={loaded.state}
          schemaPath={collectionSlug}
        >
          {settling ? <span aria-hidden className={`${baseClass}__spinner`} /> : null}
          <ReadyCellEditorFields
            action={action}
            drafts={drafts}
            error={error}
            field={field}
            handleRef={fields.ref}
            initialText={initialText}
            pendingDone={pendingDone}
            onDone={onDone}
            parentPath={parentPath}
            paths={paths}
            permissions={fieldPermissionsAt(permissions, parentPath)}
            refusedRef={refusedRef}
            savedRef={savedRef}
            selectAll={selectAll}
            setError={setError}
          />
        </Form>
      </OperationProvider>
    </DocumentInfoProvider>
  );
}
