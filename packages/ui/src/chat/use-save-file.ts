'use client';

import { useCallback, useEffect, useState } from 'react';

import { useChatExtensions } from './extensions.js';
import { useChatProvider } from './provider.js';

const NOTICE_MS = 4000;

/**
 * Saves a file to the app's files, or where a plugin puts them, such as Drive. `label` names the
 * menu item, and `save` is `undefined` when the app keeps no files. `notice` is the newest line
 * about the file: how the save is going, or what `say` was given. It goes a few seconds after the
 * save ends. A view that changes files without remounting passes the open file's `id`, so one
 * file's notice never shows on another.
 */
export function useSaveFile(id?: string): {
  label: string;
  notice?: string;
  save?: (file: File) => void;
  say: (text: string) => void;
} {
  const provider = useChatProvider();
  const { saveFileLabel = 'Save to Files' } = useChatExtensions();
  const [last, setLast] = useState<{ id?: string; saving?: true; text: string }>();
  const saveFile = provider?.manifest?.files ? provider.adapter.saveFile : undefined;

  useEffect(() => {
    if (!last || last.saving) return;

    const timer = setTimeout(() => setLast(undefined), NOTICE_MS);

    return () => clearTimeout(timer);
  }, [last]);

  const say = useCallback((text: string) => setLast({ id, text }), [id]);

  const save = useCallback(
    (file: File) => {
      setLast({ id, saving: true, text: `Saving ${file.name}…` });

      saveFile?.(file).then(
        () => say(`Saved ${file.name}.`),
        (error: unknown) => {
          const cancelled = error instanceof DOMException && error.name === 'AbortError';

          if (cancelled) setLast(undefined);
          else say(`Couldn't save ${file.name}.`);
        },
      );
    },
    [id, saveFile, say],
  );

  return {
    label: saveFileLabel,
    notice: last?.id === id ? last?.text : undefined,
    save: saveFile && save,
    say,
  };
}
