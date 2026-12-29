'use client';

import {
  useConfig,
  useDocumentInfo,
  useForm,
  useFormBackgroundProcessing,
  useFormModified,
  useFormProcessing,
  useLocale,
} from '@payloadcms/ui';
import { formatAdminURL } from 'payload/shared';
import { useCallback, useEffect, useRef } from 'react';

/**
 * Saves the panel's form as a draft, the request Payload's Save draft and Autosave send:
 * `draft=true`, `_status: 'draft'`, no validation, and `autosave=true` for an autosave collection,
 * so the draft replaces the last autosaved version. Resolves whether it saved. Mark complete and
 * leaving an autosaved record use it, so neither publishes nor drops an edit.
 */
export function useSaveDraft(): (options: { autosave: boolean }) => Promise<boolean> {
  const { config } = useConfig();
  const { submit } = useForm();
  const { collectionSlug, id, setUnpublishedVersionCount } = useDocumentInfo();
  const locale = useLocale();
  const localeCode = locale?.code;

  return useCallback(
    async ({ autosave }) => {
      const params = new URLSearchParams({ depth: '0', draft: 'true', 'fallback-locale': 'null' });

      if (autosave) params.set('autosave', 'true');
      if (localeCode) params.set('locale', localeCode);

      const editing = id !== undefined && id !== null && id !== '';
      const result = await submit({
        action: formatAdminURL({
          apiRoute: config.routes.api,
          path: `/${collectionSlug}${editing ? `/${encodeURIComponent(String(id))}` : ''}?${params}`,
        }),
        disableSuccessStatus: true,
        method: editing ? 'PATCH' : 'POST',
        overrides: { _status: 'draft' },
        skipValidation: true,
        ...(autosave ? { submissionType: 'autosave' as const } : {}),
      });

      const saved = Boolean(result?.res?.ok);

      if (saved) setUnpublishedVersionCount?.((count) => count + 1);

      return saved;
    },
    [collectionSlug, config.routes.api, id, localeCode, setUnpublishedVersionCount, submit],
  );
}

/**
 * Saves a pending autosave edit before the panel leaves the record. Payload's form queue drops a
 * draft save that its own autosave replaces, so when this one is dropped it waits for the form to
 * settle and counts the edit saved once the form is no longer modified, trying once more if not.
 * Payload also drops the result of a save that a newer edit overtook, so an edit typed meanwhile is
 * saved by that second try. `true` means nothing is left to save, even while the form, which React
 * hasn't rendered again yet, still reports `modified`.
 */
export function useFlushDraft(): () => Promise<boolean> {
  const saveDraft = useSaveDraft();
  const modified = useFormModified();
  const processing = useFormProcessing();
  const backgroundProcessing = useFormBackgroundProcessing();
  const busy = processing || backgroundProcessing;
  const stateRef = useRef({ busy, modified, saveDraft });
  const waitersRef = useRef(new Set<() => void>());

  useEffect(() => {
    stateRef.current = { busy, modified, saveDraft };

    if (busy) return;

    for (const resolve of waitersRef.current) resolve();

    waitersRef.current.clear();
  });

  return useCallback(async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (await stateRef.current.saveDraft({ autosave: true })) return true;

      if (stateRef.current.busy) {
        await new Promise<void>((resolve) => waitersRef.current.add(resolve));
      }

      if (!stateRef.current.modified) return true;
    }

    return false;
  }, []);
}
