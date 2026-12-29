'use client';

import { useEffect, useRef, useState } from 'react';

import type { DriveAdapter } from './adapter.js';
import { type DrivePanelTabName, TAB_NAMES } from './DrivePanel.js';

const PREFERENCE_KEY = 'frogbot:drive';

type DrivePreference = { layout?: 'list' | 'grid'; panelTab?: DrivePanelTabName };

function readPreference(value: unknown): DrivePreference {
  if (!value || typeof value !== 'object') return {};

  const { layout, panelTab } = value as Record<string, unknown>;
  const tab = TAB_NAMES.find((name) => name === panelTab);

  return {
    ...(layout === 'grid' || layout === 'list' ? { layout } : {}),
    ...(tab ? { panelTab: tab } : {}),
  };
}

/** The person's Drive layout and panel tab. A pick made before the saved ones load wins. */
export function useDrivePreference(adapter: DriveAdapter): {
  saved: DrivePreference;
  remember: (next: DrivePreference) => void;
} {
  const [saved, setSaved] = useState<DrivePreference>({});
  const picked = useRef<DrivePreference>({});

  useEffect(() => {
    adapter.preferences?.get(PREFERENCE_KEY).then(
      (value) => {
        const merged = { ...readPreference(value), ...picked.current };

        setSaved(merged);

        if (Object.keys(picked.current).length) {
          adapter.preferences?.set(PREFERENCE_KEY, merged).catch(() => undefined);
        }
      },
      () => undefined,
    );
  }, [adapter]);

  const remember = (next: DrivePreference) => {
    const value = { ...saved, ...next };

    picked.current = { ...picked.current, ...next };

    setSaved(value);
    adapter.preferences?.set(PREFERENCE_KEY, value).catch(() => undefined);
  };

  return { saved, remember };
}
