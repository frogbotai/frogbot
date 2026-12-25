'use client';

import { useCallback, useEffect, useState } from 'react';

import { useChatExtensions } from './extensions.js';
import { useChatProvider } from './provider.js';

const NOTICE_MS = 4000;

/**
 * `useSaveFile` for a panel that changes files in place. A notice shows only while the file it is
 * about, `id`, is open, and `say` puts another line in its place.
 */
export function useSaveOpenFile(id?: string): {
  label: string;
  notice?: string;
  save?: (file: File) => void;
  say: (text: string) => void;
} {
  const provider = useChatProvider();
  const { saveFileLabel = 'Save to Files' } = useChatExtensions();
  const [last, setLast] = useState<{ id?: string; saving?: true; text: string }>();
  const shown = last?.id === id ? last : undefined;
  const saveFile = provider?.manifest?.files ? provider.adapter.saveFile : undefined;

  useEffect(() => {
    if (!shown || shown.saving) return;

    const timer = setTimeout(() => setLast(undefined), NOTICE_MS);

    return () => clearTimeout(timer);
  }, [shown]);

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

  return { label: saveFileLabel, notice: shown?.text, save: saveFile && save, say };
}

/**
 * Saves a file to the app's files, or where a plugin puts them, such as Drive. `label` names the
 * menu item, and `notice` says how the save is going, until a few seconds after it ends. `save`
 * is `undefined` when the app keeps no files.
 */
export function useSaveFile(): { label: string; notice?: string; save?: (file: File) => void } {
  const { label, notice, save } = useSaveOpenFile();

  return { label, notice, save };
}
