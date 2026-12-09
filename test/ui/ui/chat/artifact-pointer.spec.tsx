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

  const readArtifact = vi.fn((id: string | number) =>
    docs.has(String(id)) ? Promise.resolve(toStored(String(id))) : Promise.reject(new Error('404')),
  );

  const adapter = {
    loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'general', transcribe: false }),
    readArtifact,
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

const tick = () => act(() => Promise.resolve());

describe('artifact tool calls naming a pointer', () => {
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

  for (const id of ['a1', 'artifact:a1']) {
    it(`an agent edit naming ${id} flushes the person's pending edit and locks the panel`, async () => {
      const user = userEvent.setup();
      const { adapter, saveArtifact } = makeServer({
        a1: { content: 'Old', revision: 2 },
      });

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
      await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));

      expect(saveArtifact).not.toHaveBeenCalled();

      rerender(
        view(
          toolPart('artifact_edit', 'e1', 'input-available', {
            id,
            baseRevision: 2,
            find: 'Old',
            replace: 'New',
          }),
        ),
      );

      await tick();
      await tick();

      expect(saveArtifact).toHaveBeenCalledWith('a1', { content: 'Old (edited)', revision: 2 });
      expect(panel.entry?.id).toBe('a1');
    });
  }
});
