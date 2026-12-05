'use client';

import { useEffect, useState } from 'react';

import type { ExcelLimits } from './excel-read.js';
import type { OfficeRequest, OfficeResult } from './office-read.js';
import { runOffice } from './office-run.js';

/** The worker's result for `blob`, or `undefined` while it reads. Nothing runs while `skip` is set. */
export function useOffice({
  blob,
  kind,
  limits,
  skip,
}: {
  blob: Blob;
  kind: OfficeRequest['kind'];
  limits?: ExcelLimits;
  skip: boolean;
}): OfficeResult | undefined {
  const [state, setState] = useState<{ blob: Blob; result: OfficeResult }>();
  const columns = limits?.columns;
  const rows = limits?.rows;

  useEffect(() => {
    if (skip) return;

    let stop: (() => void) | undefined;
    let cancelled = false;

    void blob.arrayBuffer().then((buffer) => {
      if (cancelled) return;

      const request: OfficeRequest =
        kind === 'excel'
          ? { kind, buffer, limits: { columns: columns ?? 200, rows: rows ?? 10_000 } }
          : { kind, buffer };

      stop = runOffice(request, (result) => setState({ blob, result }));
    });

    return () => {
      cancelled = true;
      stop?.();
    };
  }, [blob, columns, kind, rows, skip]);

  return state?.blob === blob ? state.result : undefined;
}
