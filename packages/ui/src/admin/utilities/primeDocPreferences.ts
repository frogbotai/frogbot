import type { DocumentPreferences } from 'payload';
import { formatAdminURL } from 'payload/shared';

export type PrimeDocPreferencesProps = {
  apiRoute: string;
  collectionSlug: string;
  id: string;
  signal: AbortSignal;
  syncPreference: (key: string, value: DocumentPreferences | null) => void;
};

/**
 * Loads the record's document preferences and hands them to Payload's preference cache, so the
 * record's form never fetches them itself. Payload's own fetch never settles when the network fails,
 * which would hold the form's request queue, and every save after it, forever. This one rejects.
 */
export async function primeDocPreferences({
  apiRoute,
  collectionSlug,
  id,
  signal,
  syncPreference,
}: PrimeDocPreferencesProps): Promise<DocumentPreferences> {
  const key = `collection-${collectionSlug}-${id}`;
  const response = await fetch(formatAdminURL({ apiRoute, path: `/payload-preferences/${key}` }), {
    credentials: 'include',
    signal,
  });

  const value =
    response.status === 200
      ? (((await response.json()) as { value?: DocumentPreferences }).value ?? null)
      : null;

  syncPreference(key, value);

  return value ?? { fields: {} };
}
