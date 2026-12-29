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
  type ArtifactSaveResult,
  type ArtifactViewProps,
  type StoredArtifact,
} from '../../../../packages/ui/src/exports/chat-artifacts';

type Seen = Pick<ArtifactViewProps<string>, 'content' | 'streaming'>;

let seen: Seen[] = [];
let panel: SidePanelContextValue;

function Probe({ content, setContent, streaming }: ArtifactViewProps<string>) {
  seen.push({ content, streaming });

  return (
    <div>
      <p data-testid="probe">{content}</p>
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

function makeAdapter(
  stored: StoredArtifact,
  save: (change: { content: unknown; revision: number }) => ArtifactSaveResult,
) {
  const saveArtifact = vi.fn((_id: unknown, change: { content: unknown; revision: number }) =>
    Promise.resolve(save(change)),
  );

  const adapter = {
    loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'general', transcribe: false }),
    readArtifact: vi.fn(() => Promise.resolve(stored)),
    saveArtifact,
  } as unknown as ChatPlatformAdapter;

  return { adapter, saveArtifact };
}

function writePart(
  state: DynamicToolUIPart['state'],
  content: string,
  output?: unknown,
): DynamicToolUIPart {
  const input = { id: 'a1', baseRevision: 2, content };

  return (
    state === 'output-available'
      ? { type: 'dynamic-tool', toolName: 'artifact_write', toolCallId: 'w1', state, input, output }
      : { type: 'dynamic-tool', toolName: 'artifact_write', toolCallId: 'w1', state, input }
  ) as DynamicToolUIPart;
}

const stored: StoredArtifact = {
  id: 'a1',
  kind: 'probe',
  title: 'Plan',
  content: 'Old plan',
  revision: 2,
  updatedBy: 'person',
};

function chatPanel() {
  return screen.getByRole('complementary', { name: 'Chat panel' });
}

describe('artifacts streaming into the panel', () => {
  beforeEach(() => {
    seen = [];

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('streams a partial write read-only, holds autosave, then saves the person’s edit on the new revision', async () => {
    const user = userEvent.setup();
    const { adapter, saveArtifact } = makeAdapter(stored, ({ content, revision }) => ({
      saved: { ...stored, content, revision: revision + 1 },
    }));

    const view = (part: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          <ToolPart part={part} />
        </ChatShell>
      </ChatProvider>
    );

    const { rerender } = render(view(writePart('input-streaming', 'Hel')));

    expect(await within(chatPanel()).findByText('Agent editing…')).toBeTruthy();
    expect(screen.getByTestId('probe').textContent).toBe('Hel');

    rerender(view(writePart('input-streaming', 'Hello wor')));

    expect(screen.getByTestId('probe').textContent).toBe('Hello wor');
    expect(seen.filter(({ streaming }) => streaming).map(({ content }) => content)).toEqual(
      expect.arrayContaining(['Hel', 'Hello wor']),
    );

    vi.useFakeTimers({ shouldAdvanceTime: true });
    await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));

    act(() => {
      vi.advanceTimersByTime(ARTIFACT_AUTOSAVE_MS * 2);
    });

    vi.useRealTimers();

    expect(saveArtifact).not.toHaveBeenCalled();
    expect(screen.getByTestId('probe').textContent).toBe('Hello wor');

    rerender(
      view(
        writePart('output-available', 'Hello world', {
          id: 'a1',
          kind: 'probe',
          title: 'Plan',
          revision: 3,
        }),
      ),
    );

    expect(screen.queryByText('Agent editing…')).toBeNull();
    expect(screen.getByTestId('probe').textContent).toBe('Hello world');
    expect(seen.at(-1)).toEqual({ content: 'Hello world', streaming: false });

    await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));

    await waitFor(
      () =>
        expect(saveArtifact).toHaveBeenCalledWith('a1', {
          content: 'Hello world (edited)',
          revision: 3,
        }),
      {
        timeout: 2500,
      },
    );
  });

  it('never takes the panel from the person: the card opens it instead', async () => {
    const user = userEvent.setup();
    const { adapter } = makeAdapter(stored, () => ({ saved: stored }));

    const view = (part: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          <ToolPart part={part} />
        </ChatShell>
      </ChatProvider>
    );

    const { rerender } = render(view(writePart('input-available', 'Old plan')));

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'companies/42', kind: 'record', label: 'Acme' }));

    rerender(view({ ...writePart('input-streaming', 'New'), toolCallId: 'w2' }));

    expect(panel.entry?.id).toBe('companies/42');

    await user.click(screen.getByRole('button', { name: /^Open Writing/ }));

    expect(panel.entry).toMatchObject({ kind: 'artifact', id: 'a1' });
  });

  it('shows the newer version and says so when a person’s save conflicts with the agent’s', async () => {
    const user = userEvent.setup();
    const { adapter } = makeAdapter(stored, () => ({
      conflict: { currentRevision: 4, updatedBy: 'agent', latestContent: 'Agent version' },
    }));

    render(
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
        </ChatShell>
      </ChatProvider>,
    );

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Plan' }));

    await user.click(await within(chatPanel()).findByRole('button', { name: 'Edit' }));

    expect(await within(chatPanel()).findByRole('alert', {}, { timeout: 2500 })).toBeTruthy();
    expect(screen.getByTestId('probe').textContent).toBe('Agent version');
  });
});
