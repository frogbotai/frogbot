'use client';

import { useMemo, useState } from 'react';

import { createRestDriveAdapter } from './adapter.js';
import { DrivePage } from './DrivePage.js';
import { readLocation } from './use-drive.js';

/** The Drive page as the admin mounts it, over the admin's REST API. */
export function DriveAdmin({ apiRoute, query }: { apiRoute: string; query: string }) {
  const adapter = useMemo(() => createRestDriveAdapter({ apiRoute }), [apiRoute]);
  const [initialLocation] = useState(() => readLocation(new URLSearchParams(query)));

  return <DrivePage adapter={adapter} initialLocation={initialLocation} />;
}
