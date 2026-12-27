'use client';

import type { ArtifactKinds } from '@frogbotai/ui/chat/artifacts';
import { useMemo, useState } from 'react';

import { createRestDriveAdapter } from './adapter.js';
import { DrivePage } from './DrivePage.js';
import { readLocation } from './use-drive.js';

/** The Drive page as the admin mounts it, over the admin's REST API. */
export function DriveAdmin({
  apiRoute,
  artifactKinds,
  query,
}: {
  apiRoute: string;
  artifactKinds?: ArtifactKinds;
  query: string;
}) {
  const adapter = useMemo(() => createRestDriveAdapter({ apiRoute }), [apiRoute]);
  const [initialLocation] = useState(() => readLocation(new URLSearchParams(query)));

  return (
    <DrivePage adapter={adapter} artifactKinds={artifactKinds} initialLocation={initialLocation} />
  );
}
