'use client';

import { Button } from '@frogbotai/ui';
import { useFormFields } from '@frogbotai/ui/admin';

/** On a task: a link to the chat where its worker did the work. */
export function OpenChat() {
  const chat = useFormFields(
    ([fields]) => fields?.chat?.value as string | undefined,
  );

  if (!chat) return null;

  return (
    <Button asChild size="sm" variant="outline">
      <a href={`/agents/worker/${chat}`}>Open the worker&apos;s chat</a>
    </Button>
  );
}
