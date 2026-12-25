import { toast } from '@payloadcms/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CellToggleProvider,
  useCellToggle,
} from '../../../../../packages/ui/src/admin/views/List/cellEdit/CellToggle.client.js';
import { RowDoneCheck } from '../../../../../packages/ui/src/admin/widgets/CollectionQuery/RowDoneCheck.client.js';

vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ permissions: { collections: {} } }),
  toast: Object.assign(vi.fn(), { dismiss: vi.fn(), error: vi.fn(), success: vi.fn() }),
  useConfig: () => ({
    config: { routes: { api: '/api' } },
    getEntityConfig: () => ({ slug: 'tasks', versions: undefined }),
  }),
  useLocale: () => ({ code: 'en' }),
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  useTranslation: () => ({ i18n: { language: 'en', t: (key: string) => key } }),
}));

vi.mock('../../../../../packages/ui/src/admin/views/panel/RecordPanelProvider.client.js', () => ({
  useRecordPanel: () => ({ guard: (run: () => void) => run(), reload: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('dashboard row done check', () => {
  it('shows a done record as done when useAsDone is a nested path', () => {
    vi.stubGlobal('fetch', vi.fn());

    render(
      <RowDoneCheck
        collectionSlug="tasks"
        disabled={false}
        done
        id="1"
        useAsDone="progress.done"
      />,
    );

    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('true');
  });
});

function Cell({ initial }: { initial: boolean }) {
  const [shown, setShown] = useState(initial);
  const toggle = useCellToggle('1', 'flag');

  return (
    <button aria-pressed={shown} onClick={() => toggle?.(!shown, setShown)} type="button">
      flag
    </button>
  );
}

describe('list checkbox cell, two quick clicks and a failed first save', () => {
  it('shows the value the server still holds', async () => {
    const answers: ((response: Response) => void)[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => answers.push(resolve))),
    );

    render(
      <CellToggleProvider collectionSlug="tasks" columns={['flag']}>
        <Cell initial={false} />
      </CellToggleProvider>,
    );

    const button = screen.getByRole('button');

    fireEvent.click(button);
    fireEvent.click(button);

    expect(answers).toHaveLength(1);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    act(() => {
      answers[0]?.(
        new Response(JSON.stringify({ errors: [{ message: 'Nope' }] }), { status: 400 }),
      );
    });

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await act(() => Promise.resolve());

    expect(answers).toHaveLength(1);
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });
});
