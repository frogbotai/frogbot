import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SlidesArtifact } from '../../../packages/plugins/plugin-slides/src/client/SlidesArtifact.js';
import {
  slidesArtifact,
  type SlidesDeck,
} from '../../../packages/plugins/plugin-slides/src/index.js';
import type { ChatPlatformAdapter } from '../../../packages/ui/src/chat/adapter.js';
import { createArtifactStore } from '../../../packages/ui/src/chat/artifacts/store.js';
import type {
  ArtifactSaveResult,
  StoredArtifact,
} from '../../../packages/ui/src/chat/artifacts/types.js';

function deck(text: string): SlidesDeck {
  return {
    ...slidesArtifact.defaultContent(),
    slides: [
      { id: 'story', html: `<section id="story"><div class="metric">${text}</div></section>` },
    ],
  };
}

function server() {
  let stored: StoredArtifact = {
    id: '1',
    kind: 'slides',
    title: 'Pilot',
    content: deck('42%'),
    revision: 1,
    updatedBy: 'agent',
  };

  const saveArtifact = vi.fn((_id: string | number, change: { content: unknown }) => {
    stored = {
      ...stored,
      content: change.content,
      revision: stored.revision + 1,
      updatedBy: 'person',
    };

    return Promise.resolve<ArtifactSaveResult>({ saved: stored });
  });

  const adapter: Pick<ChatPlatformAdapter, 'readArtifact' | 'saveArtifact'> = {
    readArtifact: () => Promise.resolve(stored),
    saveArtifact,
  };

  return { adapter, saveArtifact };
}

describe('Slide history across an agent stream', () => {
  it('keeps the agent edit undoable when a manual edit saves as the agent starts writing', async () => {
    const { adapter, saveArtifact } = server();
    const store = createArtifactStore(adapter as ChatPlatformAdapter);

    store.load('1');
    await vi.waitFor(() => expect(store.get('1').record).toBeDefined());

    function Live() {
      const state = useSyncExternalStore(store.subscribe, () => store.get('1'));
      const common = {
        artifact: state.record!,
        setActions: vi.fn(),
        setContent: (next: SlidesDeck) => store.edit('1', next),
        setPanelContext: vi.fn(),
        status: 'idle' as const,
      };

      return state.streaming ? (
        <SlidesArtifact {...common} content={state.content as SlidesDeck} streaming />
      ) : (
        <SlidesArtifact {...common} content={state.content as SlidesDeck} streaming={false} />
      );
    }

    const { container } = render(<Live />);
    const stage = within(container.querySelector<HTMLElement>('.fb-slides-stage-frame')!);
    const metric = stage.getByText('42%');

    fireEvent.doubleClick(metric);
    metric.textContent = '43%';
    fireEvent.blur(metric);

    act(() => store.stream('1', { content: deck('Part') }));
    await vi.waitFor(() => expect(store.get('1').record?.revision).toBe(2));

    expect(saveArtifact).toHaveBeenCalledOnce();

    act(() =>
      store.settle('1', { id: '1', kind: 'slides', title: 'Pilot', revision: 3 }, deck('45%')),
    );

    const undo = screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' });

    expect(undo.title).toBe('Undo agent edit');
    expect(undo.disabled).toBe(false);
  });
});
