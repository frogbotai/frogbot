import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DynamicToolUIPart } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { createArtifactStore } from '../../../../packages/ui/src/chat/artifacts/store';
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

type Doc = { content: string; revision: number; updatedBy?: 'agent' | 'person' };

function makeServer(initial: Record<string, Doc>) {
  const docs = new Map(Object.entries(initial));

  const toStored = (id: string): StoredArtifact => ({
    id,
    kind: 'probe',
    title: `Doc ${id}`,
    content: docs.get(id)!.content,
    revision: docs.get(id)!.revision,
    updatedBy: docs.get(id)!.updatedBy ?? 'person',
  });

  const saveArtifact = vi.fn(
    (id: string | number, change: { content: unknown; revision: number }) => {
      const doc = docs.get(String(id))!;

      if (change.revision !== doc.revision) {
        return Promise.resolve<ArtifactSaveResult>({
          conflict: {
            currentRevision: doc.revision,
            updatedBy: doc.updatedBy ?? 'person',
            latestContent: doc.content,
          },
        });
      }

      docs.set(String(id), {
        content: String(change.content),
        revision: doc.revision + 1,
        updatedBy: 'person',
      });

      return Promise.resolve<ArtifactSaveResult>({ saved: toStored(String(id)) });
    },
  );

  const readArtifact = vi.fn((id: string | number) => Promise.resolve(toStored(String(id))));

  const adapter = {
    loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'general', transcribe: false }),
    readArtifact,
    saveArtifact,
  } as unknown as ChatPlatformAdapter;

  return { adapter, saveArtifact, readArtifact, docs };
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

const tick = () => act(() => Promise.resolve());

describe('artifact lifecycle', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('a write whose card unmounts mid-stream settles, so the person can edit again', async () => {
    const user = userEvent.setup();
    const { adapter, saveArtifact } = makeServer({ a1: { content: 'Old', revision: 2 } });

    const view = (part?: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          {part ? <ToolPart part={part} /> : null}
        </ChatShell>
      </ChatProvider>
    );

    const input = { id: 'a1', baseRevision: 2, content: 'Agent dra' };
    const { rerender } = render(view(toolPart('artifact_write', 'w1', 'input-streaming', input)));

    await tick();
    await waitFor(() => expect(screen.getByTestId('probe').dataset.streaming).toBe('true'));

    rerender(view());

    await waitFor(() => expect(screen.getByTestId('probe').dataset.streaming).toBe('false'));
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Old'));

    await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(saveArtifact).toHaveBeenCalled(), { timeout: 2500 });
  });

  it('endStreams settles a stream that a stopped turn left open', async () => {
    const { adapter, saveArtifact } = makeServer({ a1: { content: 'Old', revision: 2 } });
    const store = createArtifactStore(adapter);

    store.load('a1');
    await vi.waitFor(() => expect(store.get('a1').record).toBeDefined());

    store.stream('a1', { content: 'Agent dra' });
    store.endStreams();

    expect(store.get('a1')).toMatchObject({ streaming: false, content: 'Old', dirty: false });

    store.edit('a1', 'Mine');
    await store.flushAll();

    expect(saveArtifact).toHaveBeenCalledWith('a1', { content: 'Mine', revision: 2 });
  });

  it('reopening an artifact refetches it, so an edit builds on the newest revision', async () => {
    const user = userEvent.setup();
    const { adapter, saveArtifact, docs } = makeServer({ a1: { content: 'Old', revision: 2 } });

    render(
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
        </ChatShell>
      </ChatProvider>,
    );

    await tick();
    act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Old'));
    act(() => panel.close());

    docs.set('a1', { content: 'Agent v3', revision: 3, updatedBy: 'agent' });

    act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Agent v3'));

    await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));

    await waitFor(
      () =>
        expect(saveArtifact).toHaveBeenCalledWith('a1', {
          content: 'Agent v3 (edited)',
          revision: 3,
        }),
      { timeout: 2500 },
    );

    expect(docs.get('a1')?.content).toBe('Agent v3 (edited)');
  });

  it('a finished write the card never streamed raises a stale record', async () => {
    const { adapter, readArtifact, docs } = makeServer({ a1: { content: 'Old', revision: 2 } });

    const view = (part?: DynamicToolUIPart) => (
      <ChatProvider adapter={adapter} artifactKinds={kinds}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          {part ? <ToolPart part={part} /> : null}
        </ChatShell>
      </ChatProvider>
    );

    const { rerender } = render(view());

    await tick();
    act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Old'));

    docs.set('a1', { content: 'Background', revision: 3, updatedBy: 'agent' });
    readArtifact.mockClear();

    const input = { id: 'a1', baseRevision: 2, content: 'Background' };

    rerender(
      view(
        toolPart('artifact_write', 'w9', 'output-available', input, {
          id: 'a1',
          kind: 'probe',
          title: 'Doc a1',
          revision: 3,
        }),
      ),
    );

    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Background'));

    expect(readArtifact).toHaveBeenCalled();
  });

  it('a conflict keeps the person’s lost edit and names who saved', async () => {
    const { adapter, docs } = makeServer({ a1: { content: 'Old', revision: 2 } });
    const store = createArtifactStore(adapter);

    store.load('a1');
    await vi.waitFor(() => expect(store.get('a1').record).toBeDefined());

    docs.set('a1', { content: 'Other tab', revision: 3, updatedBy: 'person' });
    store.edit('a1', 'My paragraph');
    await store.flushAll();

    const state = store.get('a1');

    expect(state.content).toBe('Other tab');
    expect(state.lostEdit).toBe('My paragraph');
    expect(state.notice).not.toMatch(/agent/i);
  });

  it('refresh drops a rejected agent draft even when a slow save lands first', async () => {
    const { adapter, saveArtifact, readArtifact } = makeServer({
      a1: { content: 'Old', revision: 2 },
    });

    const store = createArtifactStore(adapter);

    store.load('a1');
    await vi.waitFor(() => expect(store.get('a1').record).toBeDefined());

    let release!: () => void;

    saveArtifact.mockImplementationOnce(
      () =>
        new Promise<ArtifactSaveResult>((resolve) => {
          release = () =>
            resolve({
              saved: {
                id: 'a1',
                kind: 'probe',
                title: 'Doc a1',
                content: 'Mine',
                revision: 3,
                updatedBy: 'person',
              },
            });
        }),
    );

    let finishLoad!: () => void;

    readArtifact.mockImplementationOnce(
      () =>
        new Promise<StoredArtifact>((resolve) => {
          finishLoad = () =>
            resolve({
              id: 'a1',
              kind: 'probe',
              title: 'Doc a1',
              content: 'Mine',
              revision: 3,
              updatedBy: 'person',
            });
        }),
    );

    store.edit('a1', 'Mine');
    store.stream('a1', { content: 'Rejected draft' });
    store.refresh('a1');

    expect(store.get('a1').content).not.toBe('Rejected draft');

    release();
    await vi.waitFor(() => expect(store.get('a1').record?.revision).toBe(3));

    expect(store.get('a1').dirty).toBe(false);

    finishLoad();
    await tick();

    expect(store.get('a1').content).toBe('Mine');
    expect(saveArtifact).toHaveBeenCalledTimes(1);
  });

  it('a late save response never rolls back a newer settled record', async () => {
    const { adapter, saveArtifact } = makeServer({ a1: { content: 'Old', revision: 2 } });
    const store = createArtifactStore(adapter);

    store.load('a1');
    await vi.waitFor(() => expect(store.get('a1').record).toBeDefined());

    let release!: () => void;

    saveArtifact.mockImplementationOnce(
      () =>
        new Promise<ArtifactSaveResult>((resolve) => {
          release = () =>
            resolve({
              saved: {
                id: 'a1',
                kind: 'probe',
                title: 'Doc a1',
                content: 'Mine',
                revision: 3,
                updatedBy: 'person',
              },
            });
        }),
    );

    store.edit('a1', 'Mine');

    const saving = store.flushAll();

    store.stream('a1', { content: 'Agent v4' });
    store.settle('a1', { id: 'a1', kind: 'probe', title: 'Doc a1', revision: 4 }, 'Agent v4');
    release();
    await saving;

    expect(store.get('a1').record?.revision).toBe(4);
    expect(store.get('a1').content).toBe('Agent v4');
  });

  it('flushAll sends a pending edit before the next message', async () => {
    vi.useFakeTimers();

    const { adapter, saveArtifact } = makeServer({ a1: { content: 'Old', revision: 2 } });
    const store = createArtifactStore(adapter);

    store.load('a1');
    await vi.waitFor(() => expect(store.get('a1').record).toBeDefined());

    store.edit('a1', 'Fixed typo');
    await store.flushAll();

    expect(saveArtifact).toHaveBeenCalledWith('a1', { content: 'Fixed typo', revision: 2 });
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(ARTIFACT_AUTOSAVE_MS * 2);

    expect(saveArtifact).toHaveBeenCalledTimes(1);
  });
});
