'use client';

import { useSidePanel } from '@frogbotai/ui';
import { ARTIFACT_AUTOSAVE_MS, type ArtifactSaveStatus } from '@frogbotai/ui/chat/artifacts';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type DriveAdapter, type DriveArtifactData, DriveRequestError } from './adapter.js';

type SaveFailure = 'conflict' | 'forbidden' | 'retry';

type Edit = { content: unknown };

type Draft = Edit & { revision: number; status: ArtifactSaveStatus; failure?: SaveFailure };

function saveFailure(error: unknown): SaveFailure {
  if (error instanceof DriveRequestError) {
    if (error.status === 409) return 'conflict';
    if (error.status === 403 || error.status === 404) return 'forbidden';
  }

  return 'retry';
}

/**
 * One open artifact's draft. Only one write can own a revision. Edits made during that write
 * follow it using the new revision, including when closing or changing the panel.
 */
export function useDriveDraft(
  id: string | number,
  artifact: DriveArtifactData | undefined,
  save: DriveAdapter['saveArtifact'],
  onChanged?: () => void,
) {
  const setGuard = useSidePanel()?.setGuard;
  const [draft, setDraft] = useState<Draft>();
  const revision = useRef<number | undefined>(undefined);
  const pending = useRef<Edit | undefined>(undefined);
  const saving = useRef<Promise<boolean> | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const failure = useRef<SaveFailure | undefined>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (saving.current) return saving.current;
    if (!pending.current || !save || !artifact) return Promise.resolve(true);

    const write = async () => {
      while (pending.current) {
        const edit = pending.current;
        const base = revision.current ?? artifact.revision;

        setDraft({ ...edit, revision: base, status: 'saving' });

        try {
          const saved = await save(id, { content: edit.content, revision: base });

          revision.current = saved.revision;

          if (pending.current === edit) {
            pending.current = undefined;
            setDraft({ content: saved.content, revision: saved.revision, status: 'saved' });
          }
        } catch (error) {
          failure.current = saveFailure(error);

          setDraft({
            ...(pending.current ?? edit),
            revision: base,
            status: 'error',
            failure: failure.current,
          });

          return false;
        }
      }

      onChanged?.();

      return true;
    };

    saving.current = write().finally(() => {
      saving.current = undefined;
    });

    return saving.current;
  }, [artifact, id, onChanged, save]);

  const edit = useCallback(
    (content: unknown) => {
      if (!save || !artifact) return;

      pending.current = { content };
      const blocked = failure.current === 'conflict' || failure.current === 'forbidden';

      setDraft({
        content,
        revision: revision.current ?? artifact.revision,
        status: blocked ? 'error' : saving.current ? 'saving' : 'unsaved',
        failure: blocked ? failure.current : undefined,
      });

      if (blocked || saving.current) return;

      failure.current = undefined;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), ARTIFACT_AUTOSAVE_MS);
    },
    [artifact, flush, save],
  );

  useEffect(() => {
    if (!artifact || !save) return;

    let destination: { proceed: () => void; held?: () => void } | undefined;

    setGuard?.((proceed, options?: { held?: () => void }) => {
      destination?.held?.();
      destination = undefined;

      if (!pending.current) {
        proceed();

        return;
      }

      if (failure.current) {
        options?.held?.();

        return;
      }

      const next = { proceed, held: options?.held };
      destination = next;

      void flush().then((saved) => {
        if (destination !== next) return;

        destination = undefined;

        if (saved && !pending.current) next.proceed();
        else next.held?.();
      });
    });

    const warn = (event: BeforeUnloadEvent) => {
      if (pending.current) event.preventDefault();
    };

    window.addEventListener('beforeunload', warn);

    return () => {
      destination?.held?.();
      destination = undefined;
      setGuard?.(undefined);
      window.removeEventListener('beforeunload', warn);
      clearTimeout(timer.current);
      if (pending.current && !failure.current) void flush();
    };
  }, [artifact, flush, save, setGuard]);

  const retry = () => {
    failure.current = undefined;
    void flush();
  };

  const discard = () => {
    pending.current = undefined;
    clearTimeout(timer.current);
  };

  return { draft, edit, retry, discard };
}
