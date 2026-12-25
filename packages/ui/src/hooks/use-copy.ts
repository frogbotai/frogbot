'use client';

import { useEffect, useRef, useState } from 'react';

import { copyText } from '../lib/copy-text.js';

const COPIED_MS = 1500;

/** Copies text, and says for a moment whether it worked. Copying again restarts the moment. */
export function useCopy() {
  const [result, setResult] = useState<'copied' | 'failed'>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (text: string): Promise<boolean> => {
    const copied = await copyText(text);

    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(undefined), COPIED_MS);
    setResult(copied ? 'copied' : 'failed');

    return copied;
  };

  return { copy, result };
}
