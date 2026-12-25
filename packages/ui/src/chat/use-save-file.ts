'use client';

import { useCallback, useEffect, useState } from 'react';

import { useChatExtensions } from './extensions.js';
import { useChatProvider } from './provider.js';

const NOTICE_MS = 4000;

type SavedFile = { name: string; state: 'saving' | 'saved' | 'failed' };

const notices: Record<SavedFile['state'], (name: string) => string> = {
  saving: (name) => `Saving ${name}…`,
  saved: (name) => `Saved ${name}.`,
  failed: (name) => `Couldn't save ${name}.`,
};

/**
 * Saves a file to the app's files, or where a plugin puts them, such as Drive. `label` names the
 * menu item, and `notice` says how the save is going, until a few seconds after it ends. `save`
 * is `undefined` when the app keeps no files.
 */
export function useSaveFile(): { label: string; notice?: string; save?: (file: File) => void } {
  const provider = useChatProvider();
  const { saveFileLabel = 'Save to Files' } = useChatExtensions();
  const [last, setLast] = useState<SavedFile>();
  const saveFile = provider?.manifest?.files ? provider.adapter.saveFile : undefined;

  useEffect(() => {
    if (!last || last.state === 'saving') return;

    const timer = setTimeout(() => setLast(undefined), NOTICE_MS);

    return () => clearTimeout(timer);
  }, [last]);

  const save = useCallback(
    (file: File) => {
      const { name } = file;

      setLast({ name, state: 'saving' });

      saveFile?.(file).then(
        () => setLast({ name, state: 'saved' }),
        (error: unknown) => {
          const cancelled = error instanceof DOMException && error.name === 'AbortError';

          setLast(cancelled ? undefined : { name, state: 'failed' });
        },
      );
    },
    [saveFile],
  );

  return {
    label: saveFileLabel,
    notice: last && notices[last.state](last.name),
    save: saveFile && save,
  };
}
