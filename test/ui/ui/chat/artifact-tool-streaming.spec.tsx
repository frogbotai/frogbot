import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DynamicToolUIPart } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { ToolPart } from '../../../../packages/ui/src/chat/tool-part';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';
import {
  ARTIFACT_AUTOSAVE_MS,
  type ArtifactKinds,
  type ArtifactViewProps,
  type StoredArtifact,
} from '../../../../packages/ui/src/exports/chat-artifacts';

let panel: SidePanelContextValue;

function Probe({ content, setContent, streaming }: ArtifactViewProps<string>) {
  return (
    <div>
      <p data-testid="probe" data-streaming={String(streaming)}>
        {content}
      </p>
      <button onClick={() => setContent(`${content} (edited)`)} type="button">
        Edit
      </button>
    </div>
  );
}

const kinds: ArtifactKinds = { probe: Probe };

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function makeServer(initial: Record<string, { content: string; revision: number }>) {
  const docs = new Map(Object.entries(initial));

  const toStored = (id: string): StoredArtifact => ({
    id,
    kind: 'probe',
    title: `Doc ${id}`,
    content: docs.get(id)!.content,
    revision: docs.get(id)!.revision,
    updatedBy: 'person',
  });

  const saveArtifact = vi.fn(
    (id: string | number, change: { content: unknown; revision: number }) => {
      const doc = docs.get(String(id))!;

      if (change.revision !== doc.revision) {
        return Promise.resolve({
          conflict: {
            currentRevision: doc.revision,
            updatedBy: 'person' as const,
            latestContent: doc.content,
          },
        });
      }

      docs.set(String(id), { content: String(change.content), revision: doc.revision + 1 });

      return Promise.resolve({ saved: toStored(String(id)) });
    },
  );

  const adapter = {
    loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'general', transcribe: false }),
    readArtifact: vi.fn((id: string | number) => Promise.resolve(toStored(String(id)))),
    saveArtifact,
  } as unknown as ChatPlatformAdapter;

  return { adapter, saveArtifact, docs };
}

function toolPart(
  toolName: string,
  toolCallId: string,
  state: DynamicToolUIPart['state'],
  input: unknown,
  output?: unknown,
): DynamicToolUIPart {
  return (
    state === 'output-available'
      ? { type: 'dynamic-tool', toolName, toolCallId, state, input, output }
      : { type: 'dynamic-tool', toolName, toolCallId, state, input }
  ) as DynamicToolUIPart;
}

function chatPanel() {
  return screen.getByRole('complementary', { name: 'Chat panel' });
}

describe('artifact tool cards streaming into the store', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('an artifact_edit whose first part has no input stops streaming when it finishes', async () => {
    const user = userEvent.setup();
    const { adapter, saveArtifact } = makeServer({ a1: { content: 'Old', revision: 2 } });

    const view = (part: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          <ToolPart part={part} />
        </ChatShell>
      </ChatProvider>
    );

    const input = { id: 'a1', baseRevision: 2, find: 'Old', replace: 'New' };
    const { rerender } = render(
      view(toolPart('artifact_edit', 'e1', 'input-streaming', undefined)),
    );

    rerender(view(toolPart('artifact_edit', 'e1', 'input-streaming', { id: 'a1' })));
    rerender(view(toolPart('artifact_edit', 'e1', 'input-available', input)));

    rerender(
      view(
        toolPart('artifact_edit', 'e1', 'output-available', input, {
          id: 'a1',
          kind: 'probe',
          title: 'Doc a1',
          revision: 3,
        }),
      ),
    );

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));

    await waitFor(() => expect(screen.getByTestId('probe').dataset.streaming).toBe('false'));

    await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(saveArtifact).toHaveBeenCalled(), { timeout: 2500 });
  });

  it('a partial id streaming past another artifact leaves that artifact editable', async () => {
    const user = userEvent.setup();
    const { adapter, saveArtifact } = makeServer({
      '1': { content: 'One', revision: 1 },
      '12': { content: 'Twelve', revision: 1 },
    });

    const view = (part: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          <ToolPart part={part} />
        </ChatShell>
      </ChatProvider>
    );

    const done = { id: '12', baseRevision: 1, content: 'Twelve v2' };
    const { rerender } = render(
      view(toolPart('artifact_write', 'w1', 'input-streaming', { id: '1' })),
    );

    rerender(view(toolPart('artifact_write', 'w1', 'input-streaming', { id: '12' })));
    rerender(view(toolPart('artifact_write', 'w1', 'input-available', done)));

    rerender(
      view(
        toolPart('artifact_write', 'w1', 'output-available', done, {
          id: '12',
          kind: 'probe',
          title: 'Doc 12',
          revision: 2,
        }),
      ),
    );

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: '1', kind: 'artifact', label: 'Doc 1' }));

    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('One'));
    await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));

    await waitFor(() => expect(saveArtifact).toHaveBeenCalledWith('1', expect.anything()), {
      timeout: 2500,
    });
  });

  it('a conflicted agent draft is never autosaved as the person’s edit', async () => {
    const user = userEvent.setup();
    const { adapter, saveArtifact, docs } = makeServer({ a1: { content: 'Old', revision: 2 } });

    const view = (part?: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          {part ? <ToolPart part={part} /> : null}
        </ChatShell>
      </ChatProvider>
    );

    const { rerender } = render(view());

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
    await user.click(await within(chatPanel()).findByRole('button', { name: 'Edit' }));

    const input = { id: 'a1', baseRevision: 2, content: 'Agent draft' };

    vi.useFakeTimers({ shouldAdvanceTime: true });
    rerender(view(toolPart('artifact_write', 'w1', 'input-streaming', input)));
    await act(() => Promise.resolve());
    rerender(view(toolPart('artifact_write', 'w1', 'input-available', input)));

    rerender(
      view(
        toolPart('artifact_write', 'w1', 'output-available', input, {
          code: 'version_conflict',
          currentRevision: 3,
          updatedBy: 'person',
          latestContent: 'Old (edited)',
        }),
      ),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ARTIFACT_AUTOSAVE_MS * 3);
    });

    vi.useRealTimers();

    expect(saveArtifact).not.toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({ content: 'Agent draft' }),
    );
    expect(docs.get('a1')?.content).toBe('Old (edited)');
    expect(screen.getByTestId('probe').textContent).toBe('Old (edited)');
  });
});
