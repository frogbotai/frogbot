'use client';

import { toast, useTranslation } from '@payloadcms/ui';
import { type ReactNode, useMemo } from 'react';

import { SaveRecordError } from './records/saveRecordError.js';

/** How long each kind of toast stays. Every one pauses while hovered. */
export const TOAST_DURATION = {
  error: 6000,
  errorWithRetry: 8000,
  success: 4000,
  undo: 5000,
  undoNotice: 3000,
} as const;

/** A translation function, such as Payload's `i18n.t`. */
export type Translate = (key: string, vars?: Record<string, unknown>) => string;

/** The admin's translate function, which also takes FrogBot's `frogbot:` keys. */
export function useTranslate(): Translate {
  return useTranslation().i18n.t as Translate;
}

type PayloadErrorBody = {
  errors?: { data?: { errors?: { message?: string }[] }; message?: string; name?: string }[];
};

/** Capitalizes the first letter, so a toast built from a lowercase label reads as a sentence. */
export function sentence(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function validationMessages(body: unknown): string[] {
  const [first] = (body as PayloadErrorBody | undefined)?.errors ?? [];

  if (first?.name !== 'ValidationError') return [];

  const fields = (first.data?.errors ?? []).flatMap(({ message }) => (message ? [message] : []));

  return fields.length ? fields : first.message ? [first.message] : [];
}

/**
 * What a failure says, by the one table every view uses. A save the server refused shows
 * Payload's field messages for a validation error, an access or conflict answer by status, and
 * otherwise `fallback` or "Couldn't save"; a request that never reached the server says offline or
 * unreachable; any other error shows its own message, or `fallback`. Never the raw status text.
 */
export function describeError(
  error: unknown,
  {
    fallback,
    object,
    online,
    t,
  }: { fallback?: string; object: string; online: boolean; t: Translate },
): string {
  if (typeof error === 'string') return error;

  if (error instanceof TypeError) {
    return t(online ? 'frogbot:toastUnreachable' : 'frogbot:toastOffline');
  }

  if (error instanceof SaveRecordError) {
    if (error.status === 401 || error.status === 403) return t('frogbot:toastNoAccess', { object });
    if (error.status === 409) return t('frogbot:toastConflict', { object });

    const fields = validationMessages(error.body);

    if (fields.length) return fields.join(' ');

    return fallback ?? t('frogbot:toastCouldNotSave', { object });
  }

  if (error instanceof Error && error.message) return error.message;

  return fallback ?? t('frogbot:toastCouldNotSave', { object });
}

export type NotifyErrorOptions = {
  /** A second line under the message, such as the reason each record failed. */
  description?: string;
  /** What to say when the error carries no message of its own. */
  fallback?: string;
  /** The record's singular label, lowercase, such as `task`. */
  object?: string;
  /** Runs the failed action again from the toast's Retry. */
  retry?: () => void;
};

/** The one way a view shows a toast, so wording, durations and translations can't drift. */
export type Notify = {
  /** A failed action: 8 s with Retry, 6 s without. */
  error: (error: unknown, options?: NotifyErrorOptions) => void;
  /** Something the view did on its own that the person should know, worded by the view: 4 s. */
  info: (message: string) => void;
  /** An undo-style notice with no Undo button, such as "Can't undo": 3 s. */
  notice: (key: string, vars?: Record<string, unknown>) => void;
  /** A result that isn't otherwise visible, such as a copied link: 4 s. */
  success: (key: string, vars?: Record<string, unknown>) => void;
  t: Translate;
};

/** Builds `Notify` over a translation function. */
export function createNotify(t: Translate): Notify {
  return {
    error: (
      error,
      { description, fallback, object = t('frogbot:toastRecord'), retry: offered } = {},
    ) => {
      const online = typeof navigator === 'undefined' || navigator.onLine;

      const final = error instanceof SaveRecordError && [401, 403, 409].includes(error.status ?? 0);

      const retry = final ? undefined : offered;

      toast.error(sentence(describeError(error, { fallback, object, online, t })), {
        description,
        duration: retry ? TOAST_DURATION.errorWithRetry : TOAST_DURATION.error,
        ...(retry ? { action: { label: t('frogbot:toastRetry'), onClick: retry } } : {}),
      });
    },
    info: (message) => toast.info(sentence(message), { duration: TOAST_DURATION.success }),
    notice: (key, vars) => toast(sentence(t(key, vars)), { duration: TOAST_DURATION.undoNotice }),
    success: (key, vars) =>
      toast.success(sentence(t(key, vars)), { duration: TOAST_DURATION.success }),
    t,
  };
}

/**
 * Shows or redraws the toast with this `id`, holding `action`, until `dismissToast` closes it: the
 * undo store owns its 5 s, so the toast itself never times out and can't be closed or swiped away.
 */
export function showUndoToast({
  action,
  id,
  label,
}: {
  action: ReactNode;
  id: string;
  label: string;
}): void {
  toast(label, {
    action,
    className: 'fb-undo-toast',
    closeButton: false,
    dismissible: false,
    duration: Number.POSITIVE_INFINITY,
    id,
  });
}

/** Closes a toast by its id. */
export function dismissToast(id: string): void {
  toast.dismiss(id);
}

/** `Notify` in the admin's language. */
export function useNotify(): Notify {
  const t = useTranslate();

  return useMemo(() => createNotify(t), [t]);
}
