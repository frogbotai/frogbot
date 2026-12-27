'use client';

import { useCallback, useEffect, useState } from 'react';

export async function call<T>(path: string, method = 'GET'): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body.detail ?? body.message ?? 'That did not work.');
  }

  return body as T;
}

/** Loads a path now and every `everyMs`, while the tab is shown. */
export function usePolled<T>(path: string | undefined, everyMs: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!path) return;

    try {
      setData(await call<T>(path));
      setError(undefined);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }, [path]);

  useEffect(() => {
    setData(undefined);
    void load();

    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, everyMs);

    return () => clearInterval(timer);
  }, [everyMs, load]);

  return { data, error, reload: load };
}
