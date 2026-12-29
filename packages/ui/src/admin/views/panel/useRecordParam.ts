'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

import { afterRefresh } from '../records/useLiveRefresh.js';
import { onSheetEntry, replaceRecordParam } from './panelNavigation.js';

export type WriteRecordParam = (...args: Parameters<typeof replaceRecordParam>) => void;

/**
 * `replaceRecordParam` for the panel, which shows a record at once but writes its `?record=` only
 * when no refresh of the page is in flight (`afterRefresh`). Of the writes that wait for one, the
 * last is made, and a phone sheet opened meanwhile still gets its one history entry.
 */
export function useRecordParam(): WriteRecordParam {
  const waiting = useRef<{ cancel?: () => void; push: boolean }>({ push: false });

  useLayoutEffect(
    () => () => {
      waiting.current.cancel?.();
      waiting.current = { push: false };
    },
    [],
  );

  return useCallback<WriteRecordParam>((param, { keep = false, push = false } = {}) => {
    const closes = param === undefined && !keep && !push;
    const pushes = push || (!closes && waiting.current.push);

    waiting.current.cancel?.();
    waiting.current = { push: pushes };

    waiting.current.cancel = afterRefresh(() => {
      waiting.current = { push: false };

      return replaceRecordParam(param, { keep, push: pushes && !onSheetEntry() });
    });
  }, []);
}
