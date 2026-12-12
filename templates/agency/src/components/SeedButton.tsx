'use client';

import { Alert, AlertDescription, AlertTitle, Button } from '@frogbotai/ui';
import { useConfig, useRouter } from '@frogbotai/ui/admin';
import { useState } from 'react';

type SeedState =
  | { status: 'idle' | 'seeding' | 'seeded' }
  | { status: 'failed'; error: string };

/** The Home panel's button; `SeedPanel` renders it only while the app is empty. */
export function SeedButton() {
  const { config } = useConfig();
  const router = useRouter();
  const [state, setState] = useState<SeedState>({ status: 'idle' });

  async function seedDatabase() {
    setState({ status: 'seeding' });

    try {
      const response = await fetch(
        `${config.serverURL}${config.routes.api}/seed`,
        {
          method: 'POST',
          credentials: 'include',
        },
      );

      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setState({
          status: 'failed',
          error: body.error ?? `Request failed (${response.status}).`,
        });

        return;
      }

      setState({ status: 'seeded' });
      router.refresh();
    } catch (error) {
      setState({
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return (
    <Alert variant="primary">
      <div>
        <AlertTitle>Load sample records</AlertTitle>
        <AlertDescription>
          <p>
            See the app working before you add your own: Pondside Studio's
            clients, projects, tasks, meetings, time and invoices, five
            teammates and a Drive, all dated around today. It only adds records,
            and only while the app is empty.
          </p>
          <Button
            disabled={state.status === 'seeding' || state.status === 'seeded'}
            onClick={seedDatabase}
            type="button"
          >
            {state.status === 'seeding' ? 'Loading…' : 'Load sample records'}
          </Button>
          <p role="status">
            {state.status === 'seeded' && 'Done. Open Tasks to see the work.'}
            {state.status === 'failed' && `Loading failed: ${state.error}`}
          </p>
        </AlertDescription>
      </div>
    </Alert>
  );
}
