'use client';

import { useEffect, useState } from 'react';

import type { OfficeRequest, OfficeResult } from './office-read.js';
import { runOffice } from './office-run.js';

/** The worker's result for `blob`, or `undefined` while it reads. Nothing runs while `skip` is set. */
export function useOffice({
  blob,
  kind,
  limit = 0,
  skip,
}: {
  blob: Blob;
  kind: OfficeRequest['kind'];
  limit?: number;
  skip: boolean;
}): OfficeResult | undefined {
  const [state, setState] = useState<{ blob: Blob; result: OfficeResult }>();

  useEffect(() => {
    if (skip) return;

    let stop: (() => void) | undefined;
    let cancelled = false;

    void blob.arrayBuffer().then((buffer) => {
      if (cancelled) return;

      const request: OfficeRequest = kind === 'excel' ? { kind, buffer, limit } : { kind, buffer };

      stop = runOffice(request, (result) => setState({ blob, result }));
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [blob, kind, limit, skip]);

  return state?.blob === blob ? state.result : undefined;
}
