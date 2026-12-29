'use client';

import { useConfig, useLocale } from '@payloadcms/ui';
import type { AIFieldStatus } from 'frogbot/fields';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type AIFieldDoc, watchAIFieldRecord } from './poller.js';
import { requestRegenerate } from './requests.js';

type AIRecord = Record<string, unknown>;

type AIRecordOverride = { base: AIRecord | undefined; doc: AIRecord };

type AITarget = {
  collectionSlug: string;
  draft: boolean;
  id: number | string | undefined;
  name: string;
  onDoc: (doc: AIFieldDoc) => void;
};

const statuses = new Set<unknown>(['pending', 'done', 'error', 'manual']);

export function getAIStatus(record: AIRecord | undefined, path: string): AIFieldStatus | null {
  const status = record?.[path];

  return statuses.has(status) ? (status as AIFieldStatus) : null;
}

export function getAIError(record: AIRecord | undefined, path: string): string {
  const error = record?.[path];

  return typeof error === 'string' ? error : '';
}

export function useLatestRecord(base: AIRecord | undefined) {
  const [override, setOverride] = useState<AIRecordOverride>();

  const record = override && override.base === base ? { ...base, ...override.doc } : base;

  const merge = useCallback(
    (doc: AIRecord) =>
      setOverride((current) => ({
        base,
        doc: current && current.base === base ? { ...current.doc, ...doc } : doc,
      })),
    [base],
  );

  return { overridden: record !== base, merge, record };
}

export function useAIFieldTarget(collectionSlug: string) {
  const { config, getEntityConfig } = useConfig();
  const locale = useLocale()?.code;
  const collection = getEntityConfig({ collectionSlug });

  return {
    api: config.routes.api,
    hasDrafts: Boolean(collection?.versions?.drafts),
    locale: locale || undefined,
  };
}

export function useRegenerate({ collectionSlug, draft, id, name, onDoc }: AITarget) {
  const { api, hasDrafts, locale } = useAIFieldTarget(collectionSlug);
  const [busy, setBusy] = useState(false);

  const regenerate = useCallback(() => {
    if (id === undefined) return;

    setBusy(true);

    void requestRegenerate({
      api,
      collectionSlug,
      draft,
      drafts: hasDrafts,
      id,
      locale,
      name,
    })
      .then(onDoc, () => undefined)
      .finally(() => setBusy(false));
  }, [api, collectionSlug, draft, hasDrafts, id, locale, name, onDoc]);

  return { busy, regenerate };
}

export function usePendingWatch({
  collectionSlug,
  id,
  name,
  onDoc,
  pending,
}: Omit<AITarget, 'draft'> & { pending: boolean }) {
  const { api, hasDrafts, locale } = useAIFieldTarget(collectionSlug);
  const onDocRef = useRef(onDoc);

  useEffect(() => {
    onDocRef.current = onDoc;
  });

  useEffect(() => {
    if (!pending || id === undefined) return undefined;

    return watchAIFieldRecord({
      api,
      collectionSlug,
      draft: hasDrafts,
      field: name,
      id,
      locale,
      onDoc: (doc) => {
        if (doc) onDocRef.current(doc);
      },
    });
  }, [api, collectionSlug, hasDrafts, id, locale, name, pending]);
}
