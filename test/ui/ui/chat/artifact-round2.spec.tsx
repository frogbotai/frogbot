import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DynamicToolUIPart } from 'ai';
import { $getRoot, $getSelection, $isRangeSelection, type LexicalEditor } from 'lexical';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ArtifactPanel } from '../../../../packages/ui/src/chat/artifacts/artifact-panel';
import {
  ArtifactsProvider,
  useArtifacts,
} from '../../../../packages/ui/src/chat/artifacts/context';
import { DocumentEditor } from '../../../../packages/ui/src/chat/artifacts/document/document-editor';
import { documentShortcutTransformers } from '../../../../packages/ui/src/chat/artifacts/document/markdown';
import type { ArtifactStore } from '../../../../packages/ui/src/chat/artifacts/store';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { type ChatContextPart, ContextChips } from '../../../../packages/ui/src/chat/context-chips';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider, useChatProvider } from '../../../../packages/ui/src/chat/provider';
import { ToolPart } from '../../../../packages/ui/src/chat/tool-part';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';
import type {
  ArtifactKinds,
  ArtifactSaveResult,
  ArtifactViewProps,
  StoredArtifact,
} from '../../../../packages/ui/src/exports/chat-artifacts';

let panel: SidePanelContextValue;
let store: ArtifactStore | undefined;
let seenStatus: ArtifactViewProps['status'] | undefined;

function Probe(props: ArtifactViewProps<string>) {
  seenStatus = props.status;

  return (
    <div>
      <p data-testid="probe" data-streaming={String(props.streaming)}>
        {props.content}
      </p>
      <button onClick={() => props.setContent(`${props.content ?? ''}!`)} type="button">
        Edit
      </button>
    </div>
  );
}

const kinds: ArtifactKinds = { probe: Probe };

function Capture() {
  panel = useSidePanel()!;
  store = useArtifacts()?.store;

  return null;
}

type Doc = { content: string; revision: number };

function makeServer(
  initial: Record<string, Doc>,
  { artifactTools }: { artifactTools?: string[] } = {},
) {
  const docs = new Map(Object.entries(initial));
  const toStored = (id: string): StoredArtifact => ({
    id,
    kind: 'probe',
    title: `Doc ${id}`,
    content: docs.get(id)!.content,
    revision: docs.get(id)!.revision,
    updatedBy: 'person',
  });

  let failSaves = 0;
  let holdSave: Promise<void> | undefined;

  const saveArtifact = vi.fn(async (id: string | number, change: { content: unknown }) => {
    await holdSave;

    if (failSaves > 0) {
      failSaves -= 1;
      throw new Error('offline');
    }

    const doc = docs.get(String(id))!;

    docs.set(String(id), { content: String(change.content), revision: doc.revision + 1 });

    return { saved: toStored(String(id)) } satisfies ArtifactSaveResult;
  });

  const readArtifact = vi.fn((id: string | number) =>
    docs.has(String(id)) ? Promise.resolve(toStored(String(id))) : Promise.reject(new Error('404')),
  );

  const adapter = {
    loadManifest: () =>
      Promise.resolve({
        agents: [{ slug: 'general', label: 'General', artifactTools }],
        defaultAgent: 'general',
        transcribe: false,
      }),
    readArtifact,
    saveArtifact,
  } as unknown as ChatPlatformAdapter;

  return {
    adapter,
    docs,
    readArtifact,
    saveArtifact,
    failNext: (count: number) => {
      failSaves = count;
    },
    hold: () => {
      let release!: () => void;

      holdSave = new Promise<void>((resolve) => {
        release = resolve;
      });

      return () => {
        holdSave = undefined;
        release();
      };
    },
  };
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

function shell(adapter: ChatPlatformAdapter, part?: DynamicToolUIPart) {
  return (
    <ChatProvider adapter={adapter} artifactKinds={kinds}>
      <ChatShell panel={<ChatPanel />}>
        <Capture />
        {part ? <ToolPart part={part} /> : null}
      </ChatShell>
    </ChatProvider>
  );
}

const tick = () => act(() => Promise.resolve());

describe('artifact round 2', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
    seenStatus = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('2.1 the editor never notifies React from inside a Lexical commit', () => {
    function mountEditor() {
      const onChange = vi.fn();
      const onSelection = vi.fn();

      render(<DocumentEditor markdown="Hello" onChange={onChange} onSelection={onSelection} />);

      const editable = screen.getByRole('textbox', { name: 'Document' });
      const editor = (editable as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;

      return { editor, onChange, onSelection };
    }

    it('reports an edit after the commit, once', async () => {
      const { editor, onChange } = mountEditor();

      act(() => {
        editor.update(
          () => {
            $getRoot().selectEnd();
            const selection = $getSelection();

            if ($isRangeSelection(selection)) selection.insertText(' world');
          },
          { discrete: true },
        );

        expect(onChange).not.toHaveBeenCalled();
      });

      await tick();

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('Hello world');
    });

    it('reports the selection only when it changes, not on every keystroke', async () => {
      const { editor, onSelection } = mountEditor();

      act(() => {
        editor.update(() => $getRoot().selectEnd(), { discrete: true });
      });

      await tick();
      onSelection.mockClear();

      for (const letter of 'abc') {
        act(() => {
          editor.update(
            () => {
              const selection = $getSelection();

              if ($isRangeSelection(selection)) selection.insertText(letter);
            },
            { discrete: true },
          );
        });

        await tick();
      }

      expect(onSelection).not.toHaveBeenCalled();
    });
  });

  describe('2.2 panel context and custom chips', () => {
    it('shows the quoted selection on a custom context part', () => {
      const part: ChatContextPart = {
        type: 'data-quote',
        data: {
          id: '2',
          label: 'Q3 Launch Plan',
          selection: 'Paragraph one about risks and how we handle them',
        },
      };

      render(<ContextChips onRemove={() => undefined} parts={[part]} />);

      const chip = screen.getByRole('listitem');

      expect(chip.textContent).toContain('Q3 Launch Plan');
      expect(chip.textContent).toContain('Paragraph one about risks');
      expect(screen.getByRole('button', { name: 'Remove Q3 Launch Plan' })).toBeTruthy();
    });

    it('shows no chip for the open panel item with or without a selection, but one for a custom part', () => {
      const open: ChatContextPart = {
        type: 'data-panel-context',
        data: { kind: 'artifact', id: '2', label: 'Q3 Launch Plan' },
      };

      const selected: ChatContextPart = {
        type: 'data-panel-context',
        data: { kind: 'artifact', id: '3', label: 'Notes', selection: 'Highlighted text' },
      };

      const custom: ChatContextPart = { type: 'data-ticket', data: { label: 'Ticket T-4' } };

      render(<ContextChips onRemove={() => undefined} parts={[open, selected, custom]} />);

      expect(screen.getAllByRole('listitem').map((chip) => chip.textContent)).toEqual([
        'Ticket T-4',
      ]);
      expect(screen.getByRole('button', { name: 'Remove Ticket T-4' })).toBeTruthy();
    });
  });

  describe('2.3 a ChatProvider inside another', () => {
    it('keeps the outer artifact kinds and store, and exposes the kinds', async () => {
      const { adapter } = makeServer({ a1: { content: 'Hello', revision: 1 } });
      let inner: ReturnType<typeof useChatProvider>;
      let outerStore: ArtifactStore | undefined;

      function OuterCapture() {
        outerStore = useArtifacts()?.store;

        return null;
      }

      function InnerCapture() {
        inner = useChatProvider();

        return null;
      }

      render(
        <ChatProvider adapter={adapter} artifactKinds={kinds}>
          <OuterCapture />
          <ChatProvider adapter={adapter}>
            <ChatShell panel={<ChatPanel />}>
              <Capture />
              <InnerCapture />
            </ChatShell>
          </ChatProvider>
        </ChatProvider>,
      );

      await tick();
      act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));

      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Hello'));

      expect(chatPanel().querySelector('.fb-artifact-panel__raw')).toBeNull();
      expect(store).toBe(outerStore);
      expect(inner!.artifactKinds).toBe(kinds);
    });
  });

  describe('2.4 the card after Stop', () => {
    it('stops spinning once the stream is ended, and says nothing was saved', async () => {
      const { adapter } = makeServer({ a1: { content: 'Old', revision: 2 } });
      const part = toolPart('artifact_write', 'w1', 'input-streaming', {
        id: 'a1',
        baseRevision: 2,
        content: 'Agent dra',
      });

      render(shell(adapter, part));
      await tick();
      await waitFor(() => expect(screen.getByTestId('probe').dataset.streaming).toBe('true'));

      act(() => store!.endStreams());

      const card = document.querySelector('[data-artifact-call="artifact_write"]')!;

      await waitFor(() => expect(card.getAttribute('data-status')).toBe('error'));

      expect(card.textContent).not.toContain('Writing');
      expect(card.textContent).toContain('nothing was saved');
    });

    it('leaves the next call on the same artifact running, not stopped', async () => {
      const { adapter } = makeServer({ a1: { content: 'Old', revision: 2 } });
      const first = toolPart('artifact_write', 'w1', 'input-streaming', {
        id: 'a1',
        baseRevision: 2,
        content: 'Agent dra',
      });

      const view = (parts: DynamicToolUIPart[]) => (
        <ChatProvider adapter={adapter} artifactKinds={kinds}>
          <ChatShell panel={<ChatPanel />}>
            <Capture />
            {parts.map((part) => (
              <ToolPart key={part.toolCallId} part={part} />
            ))}
          </ChatShell>
        </ChatProvider>
      );

      const { rerender } = render(view([first]));

      await tick();
      await waitFor(() => expect(screen.getByTestId('probe').dataset.streaming).toBe('true'));
      act(() => store!.endStreams());

      rerender(
        view([
          first,
          toolPart('artifact_read', 'r1', 'input-available', { id: 'a1' }),
          toolPart('artifact_write', 'w2', 'input-available', {
            id: 'a1',
            baseRevision: 2,
            content: 'Again',
          }),
        ]),
      );

      await tick();

      const status = (name: string, index = 0) => {
        const cards = document.querySelectorAll(`[data-artifact-call="${name}"]`);

        return cards.item(index)?.getAttribute('data-status');
      };

      expect(status('artifact_read')).toBe('running');
      expect(status('artifact_write', 1)).toBe('running');
      expect(status('artifact_write', 0)).toBe('error');
    });

    it('leaves a parallel call running when another call on the artifact finishes first', async () => {
      const { adapter } = makeServer({ a1: { content: 'Old', revision: 2 } });
      const view = (parts: DynamicToolUIPart[]) => (
        <ChatProvider adapter={adapter} artifactKinds={kinds}>
          <ChatShell panel={<ChatPanel />}>
            <Capture />
            {parts.map((part) => (
              <ToolPart key={part.toolCallId} part={part} />
            ))}
          </ChatShell>
        </ChatProvider>
      );

      const write = (call: string, state: DynamicToolUIPart['state'], output?: unknown) =>
        toolPart(
          'artifact_write',
          call,
          state,
          { id: 'a1', baseRevision: 2, content: call },
          output,
        );

      const second = write('w2', 'input-available');
      const read = toolPart('artifact_read', 'r1', 'input-available', { id: 'a1' });
      const { rerender } = render(view([write('w1', 'input-available'), second, read]));

      await tick();

      rerender(
        view([
          write('w1', 'output-available', { id: 'a1', revision: 3, kind: 'probe' }),
          second,
          read,
        ]),
      );

      await tick();

      const cards = document.querySelectorAll('[data-artifact-call]');

      expect([...cards].map((card) => card.getAttribute('data-status'))).toEqual([
        'done',
        'running',
        'running',
      ]);
    });

    it('names a refused write as not written', async () => {
      const { adapter } = makeServer({ a1: { content: 'Old', revision: 2 } });
      const part = toolPart(
        'artifact_write',
        'w1',
        'output-available',
        { id: 'a1', baseRevision: 1, content: 'Agent' },
        { code: 'version_conflict', currentRevision: 2, updatedBy: 'person', latestContent: 'Old' },
      );

      render(shell(adapter, part));
      await tick();

      const card = document.querySelector('[data-artifact-call="artifact_write"]')!;

      expect(card.textContent).toContain("Couldn't write");
      expect(card.textContent).not.toContain('Wrote');
    });
  });

  describe('2.6 save status', () => {
    it('shows Saving… then Saved, and the kind gets the status', async () => {
      const user = userEvent.setup();
      const server = makeServer({ a1: { content: 'Hi', revision: 1 } });

      render(shell(server.adapter));
      await tick();
      act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Hi'));

      const release = server.hold();

      await user.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));

      expect(within(chatPanel()).getByText('Unsaved')).toBeTruthy();

      await waitFor(() => expect(within(chatPanel()).getByText('Saving…')).toBeTruthy(), {
        timeout: 2500,
      });

      expect(seenStatus).toBe('saving');

      release();

      await waitFor(() => expect(within(chatPanel()).getByText('Saved')).toBeTruthy());

      expect(seenStatus).toBe('saved');
    });

    it('retries a failed save on its own', async () => {
      const server = makeServer({ a1: { content: 'Hi', revision: 1 } });

      render(shell(server.adapter));
      await tick();
      act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Hi'));

      server.failNext(1);
      vi.useFakeTimers();

      fireEvent.click(within(chatPanel()).getByRole('button', { name: 'Edit' }));
      await act(() => vi.advanceTimersByTimeAsync(1100));

      expect(server.saveArtifact).toHaveBeenCalledTimes(1);
      expect(seenStatus).toBe('error');
      expect(within(chatPanel()).getByText(/Retrying/)).toBeTruthy();

      await act(() => vi.advanceTimersByTimeAsync(6000));

      expect(server.saveArtifact).toHaveBeenCalledTimes(2);
      expect(server.docs.get('a1')?.content).toBe('Hi!');
      expect(seenStatus).toBe('saved');
    });
  });

  describe('2.7 Copy in the bar', () => {
    it('copies a kind with no actions of its own in one click', async () => {
      const writeText = vi.fn(() => Promise.resolve());

      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

      const { adapter } = makeServer({ a1: { content: 'Copy me', revision: 1 } });

      render(shell(adapter));
      await tick();
      act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Copy me'));

      fireEvent.click(within(chatPanel()).getByRole('button', { name: 'Copy' }));

      expect(writeText).toHaveBeenCalledWith('Copy me');
    });

    it('shows a primary action as a bar button with the content it acts on', async () => {
      const onSelect = vi.fn();

      function WithAction({ setActions }: ArtifactViewProps<string>) {
        useEffect(
          () => setActions([{ label: 'Share', icon: 'copy', primary: true, onSelect }]),
          [setActions],
        );

        return <p data-testid="probe">x</p>;
      }

      const { adapter } = makeServer({ a1: { content: 'Body', revision: 1 } });

      render(
        <ArtifactsProvider adapter={adapter} kinds={{ probe: WithAction }}>
          <ArtifactPanel entry={{ id: 'a1', kind: 'artifact', label: 'Doc a1' }} />
        </ArtifactsProvider>,
      );

      fireEvent.click(await screen.findByRole('button', { name: 'Share' }));

      expect(onSelect).toHaveBeenCalledWith({ content: 'Body', title: 'Doc a1' });
      expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    });
  });

  describe('2.9 streaming into the panel', () => {
    it('shows the title in the bar as soon as it streams in', async () => {
      const { adapter } = makeServer({});
      const view = (input: unknown) =>
        shell(adapter, toolPart('artifact_create', 'c1', 'input-streaming', input));

      const { rerender } = render(view({ kind: 'probe' }));

      await tick();
      rerender(view({ kind: 'probe', title: 'Q3 Launch Plan', content: '# Q' }));

      await waitFor(() =>
        expect(chatPanel().querySelector('.fb-side-panel-bar__title')?.textContent).toBe(
          'Q3 Launch Plan',
        ),
      );
    });

    it('follows the stream to the bottom unless the person scrolled up', async () => {
      const { adapter } = makeServer({ a1: { content: 'Old', revision: 1 } });
      const view = (content: string) =>
        shell(
          adapter,
          toolPart('artifact_write', 'w1', 'input-streaming', {
            id: 'a1',
            baseRevision: 1,
            content,
          }),
        );

      const { rerender } = render(view('Line 1'));

      await tick();
      await waitFor(() => expect(screen.getByTestId('probe').dataset.streaming).toBe('true'));

      const body = chatPanel().querySelector('.fb-chat-panel__body')!;
      let top = 0;
      const setTop = vi.fn((value: number) => {
        top = value;
      });

      Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 1000 });
      Object.defineProperty(body, 'clientHeight', { configurable: true, value: 400 });
      Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => top, set: setTop });

      rerender(view('Line 1\nLine 2'));

      expect(setTop).toHaveBeenLastCalledWith(1000);

      top = 100;
      fireEvent.scroll(body);
      setTop.mockClear();

      rerender(view('Line 1\nLine 2\nLine 3'));

      expect(setTop).not.toHaveBeenCalled();
    });
  });

  describe('2.10 loading', () => {
    it('shows a loading state, then the content', async () => {
      const { adapter } = makeServer({ a1: { content: 'Ready', revision: 1 } });

      render(
        <ArtifactsProvider adapter={adapter} kinds={kinds}>
          <ArtifactPanel entry={{ id: 'a1', kind: 'artifact', label: 'Doc a1' }} />
        </ArtifactsProvider>,
      );

      expect(screen.getByLabelText('Loading artifact').getAttribute('aria-busy')).toBe('true');

      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Ready'));
    });

    it('offers Retry when loading fails', async () => {
      const server = makeServer({});

      render(
        <ArtifactsProvider adapter={server.adapter} kinds={kinds}>
          <ArtifactPanel entry={{ id: 'a1', kind: 'artifact', label: 'Doc a1' }} />
        </ArtifactsProvider>,
      );

      const retry = await screen.findByRole('button', { name: 'Retry' });

      server.docs.set('a1', { content: 'Back', revision: 1 });
      fireEvent.click(retry);

      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Back'));
    });
  });

  describe('2.11 markdown shortcuts', () => {
    it('never turns a half-typed table row or footnote into a node while typing', () => {
      const lines = ['| a |', '| a | b |', '[^1]: note'];
      const matches = documentShortcutTransformers.filter(
        (transformer) =>
          transformer.type === 'element' && lines.some((line) => transformer.regExp.test(line)),
      );

      expect(matches).toEqual([]);
    });
  });

  describe('2.12.2 a kind tool marked `artifact`', () => {
    it('keeps an open panel on the revision the tool saved', async () => {
      const server = makeServer(
        { a1: { content: 'Old', revision: 1 } },
        { artifactTools: ['slides_add_slide'] },
      );

      const { rerender } = render(shell(server.adapter));

      await tick();
      act(() => void panel.open({ id: 'a1', kind: 'artifact', label: 'Doc a1' }));
      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('Old'));

      server.docs.set('a1', { content: 'With a slide', revision: 2 });

      rerender(
        shell(
          server.adapter,
          toolPart(
            'slides_add_slide',
            's1',
            'output-available',
            { id: 'artifact:a1' },
            { id: 'artifact:a1', revision: 2 },
          ),
        ),
      );

      await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('With a slide'));

      expect(document.querySelector('[data-artifact-call="slides_add_slide"]')).toBeTruthy();
    });
  });

  describe('P2 the edit card', () => {
    it('shows what the edit replaced', async () => {
      const { adapter } = makeServer({ a1: { content: 'New text', revision: 2 } });
      const part = toolPart(
        'artifact_edit',
        'e1',
        'output-available',
        { id: 'a1', baseRevision: 1, find: 'Old text', replace: 'New text' },
        { id: 'a1', kind: 'probe', title: 'Doc a1', revision: 2 },
      );

      render(shell(adapter, part));
      await tick();

      const card = document.querySelector<HTMLElement>('[data-artifact-call="artifact_edit"]')!;

      fireEvent.click(within(card).getByRole('button', { name: /Edited/ }));

      expect(card.querySelector('del')?.textContent).toBe('Old text');
      expect(card.querySelector('ins')?.textContent).toBe('New text');
    });
  });
});
