'use client';

import './RecordPanelTitle.css';

import { getTranslation } from '@payloadcms/translations';
import { useDocumentInfo, useField, useFormInitializing, useTranslation } from '@payloadcms/ui';
import type { ClientField } from 'payload';
import { getFieldPermissions } from 'payload/shared';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { usePanelLayout } from './PanelConfig.client.js';
import { useTitleFocus } from './titleFocus.js';

const SAVE = '.fb-record-panel__body form :is(#action-save, #action-save-draft)';

function fitHeight(input: HTMLTextAreaElement) {
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight}px`;
}

function TitleInput({
  field,
  label,
  path,
}: {
  field: ClientField | undefined;
  label: string;
  path: string;
}) {
  const { docPermissions, hasSavePermission, id, isTrashed } = useDocumentInfo();
  const canEdit =
    !field ||
    getFieldPermissions({
      field,
      operation: id === undefined || id === null ? 'create' : 'update',
      parentName: '',
      permissions: docPermissions?.fields ?? true,
    }).operation;

  const readOnly =
    Boolean(field && 'admin' in field && field.admin?.readOnly) ||
    !canEdit ||
    !hasSavePermission ||
    isTrashed;

  const { errorMessage, setValue, showError, value } = useField<string>({ path });
  const ref = useRef<HTMLTextAreaElement>(null);
  const text = typeof value === 'string' ? value : '';
  const focus = useTitleFocus();
  const initializing = useFormInitializing();
  const latest = useRef({ id, readOnly, setValue, text });
  const creating = id === undefined || id === null || id === '';

  useLayoutEffect(() => {
    latest.current = { id, readOnly, setValue, text };
  });

  useLayoutEffect(() => {
    if (ref.current) fitHeight(ref.current);
  }, [text]);

  useLayoutEffect(() => {
    const input = ref.current;
    const current = latest.current;
    if (!input || initializing || current.readOnly) return;

    const claim = focus.claim(current.id);
    if (!claim) return;

    const next = `${current.text}${claim.text}`;

    if (claim.text) current.setValue(next);
    input.focus({ preventScroll: true });

    if (claim.select) input.select();
    else input.setSelectionRange(next.length, next.length);
  }, [focus, initializing]);

  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      fitHeight(input);
    });

    observer.observe(input);

    return () => observer.disconnect();
  }, []);

  return (
    <div
      className={['fb-record-panel-title', showError && 'fb-record-panel-title--error']
        .filter(Boolean)
        .join(' ')}
    >
      <textarea
        aria-invalid={showError || undefined}
        aria-label={label}
        className="fb-record-panel-title__input"
        id={`field-${path.replaceAll('.', '__')}`}
        name={path}
        onChange={(event) => setValue(event.target.value.replaceAll('\n', ' '))}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();

          if (event.shiftKey) return;

          const panel = event.currentTarget.closest<HTMLElement>('.fb-record-panel');

          if (creating) {
            panel?.querySelector<HTMLButtonElement>(SAVE)?.click();

            return;
          }

          event.currentTarget.blur();
          panel?.focus({ preventScroll: true });
        }}
        placeholder={label}
        readOnly={readOnly}
        ref={ref}
        rows={1}
        value={text}
      />
      {showError && errorMessage ? (
        <p className="fb-record-panel-title__error" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The record's `useAsTitle` field as a large heading under the header, edited in place. The
 * header shows it once it scrolls out of view. A new record opens with the caret in it, Enter
 * saves a new record and leaves the field of a saved one, and a double click on a record in the
 * view opens it with the title selected.
 */
export function RecordPanelTitle() {
  const layout = usePanelLayout();
  const { i18n } = useTranslation();
  const path = layout?.titlePath;
  if (!layout || !path) return null;

  const field = layout.collectionConfig.fields.find((item) => 'name' in item && item.name === path);
  const label =
    field && 'label' in field && field.label
      ? getTranslation(field.label as string, i18n)
      : getTranslation(layout.collectionConfig.labels.singular, i18n);

  return <TitleInput field={field} label={label} path={path} />;
}
