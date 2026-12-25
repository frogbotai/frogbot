import { toast } from '@frogbotai/ui/admin';

/** Saves a comment through the comments API. Shows why in a toast when it fails, and returns whether it was saved. */
export async function saveComment({
  data,
  method,
  url,
}: {
  data: Record<string, unknown>;
  method: 'PATCH' | 'POST';
  url: string;
}): Promise<boolean> {
  const response = await fetch(url, {
    body: JSON.stringify(data),
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    method,
  }).catch(() => null);

  if (response?.ok) return true;

  const result = (await response?.json().catch(() => null)) as {
    errors?: { message?: string }[];
  } | null;

  toast.error(result?.errors?.[0]?.message ?? 'The comment could not be saved.');

  return false;
}
