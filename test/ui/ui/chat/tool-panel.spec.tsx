import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import {
  type ToolActions,
  ToolActionsContext,
} from '../../../../packages/ui/src/chat/tool-actions';
import { ToolPart } from '../../../../packages/ui/src/chat/tool-part';
import type {
  ToolPartValue,
  ToolRenderer,
  ToolRendererProps,
} from '../../../../packages/ui/src/chat/tool-registry';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';

const adapter = {
  loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'support', transcribe: false }),
} as unknown as ChatPlatformAdapter;

function Browser({ part, placement, openPanel }: ToolRendererProps) {
  const url = (part.input as { url?: string } | undefined)?.url ?? '';

  return (
    <div data-placement={placement}>
      <p>{`${placement} ${url} ${part.state}`}</p>
      {openPanel ? (
        <button onClick={openPanel} type="button">
          Open browser
        </button>
      ) : null}
    </div>
  );
}

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function call(
  id: string,
  state: ToolPartValue['state'],
  url = 'https://frogbot.ai',
): ToolPartValue {
  return {
    type: 'tool-browser',
    toolCallId: id,
    state,
    input: { url },
    ...(state === 'output-available' ? { output: 'done' } : {}),
  } as ToolPartValue;
}

function renderChat(children: ReactNode, panelMode: ToolRenderer['panel']) {
  const renderers: ToolRenderer[] = [{ kind: 'browser', render: Browser, panel: panelMode }];

  return render(
    <ChatProvider adapter={adapter} toolRenderers={renderers}>
      <ChatShell panel={<ChatPanel />}>
        <Capture />
        {children}
      </ChatShell>
    </ChatProvider>,
  );
}

function chatPanel() {
  return screen.getByRole('complementary', { name: 'Chat panel' });
}

describe('tool views in the chat panel', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('hides Expand when the panel covers the page as a sheet', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: true, removeEventListener: vi.fn() })),
    );

    renderChat(<ToolPart part={call('c1', 'input-available')} />, true);
    fireEvent.click(screen.getByRole('button', { name: 'Open browser' }));

    expect(within(chatPanel()).queryByRole('button', { name: 'Expand' })).toBeNull();
    expect(within(chatPanel()).getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('draws a panel tool as a card with Open, then live in the panel', async () => {
    const { rerender } = renderChat(<ToolPart part={call('c1', 'input-available')} />, true);

    expect(screen.getByText('card https://frogbot.ai input-available')).toBeTruthy();
    expect(panel.entry).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Open browser' }));

    expect(window.location.search).toBe('?panel=tool:c1');
    expect(within(chatPanel()).getByText('panel https://frogbot.ai input-available')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open browser' })).toBeNull();

    rerender(
      <ChatProvider
        adapter={adapter}
        toolRenderers={[{ kind: 'browser', render: Browser, panel: true }]}
      >
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          <ToolPart part={call('c1', 'output-available', 'https://frogbot.ai/docs')} />
        </ChatShell>
      </ChatProvider>,
    );

    await act(() => Promise.resolve());

    expect(
      within(chatPanel()).getByText('panel https://frogbot.ai/docs output-available'),
    ).toBeTruthy();
  });

  it("opens an 'auto' tool when a call starts, only while the panel is closed", () => {
    renderChat(<ToolPart part={call('c2', 'input-streaming')} />, 'auto');

    expect(panel.entry).toMatchObject({ kind: 'tool', id: 'c2' });
    expect(within(chatPanel()).getByText(/^panel /)).toBeTruthy();
  });

  it("doesn't take the panel from what the person has open", () => {
    const tree = (children: ReactNode) => (
      <ChatProvider
        adapter={adapter}
        toolRenderers={[{ kind: 'browser', render: Browser, panel: 'auto' }]}
      >
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          {children}
        </ChatShell>
      </ChatProvider>
    );

    const { rerender } = render(tree(<ToolPart part={call('c3', 'output-available')} />));

    expect(panel.entry).toBeUndefined();

    act(() => void panel.open({ id: 'notes', kind: 'asset', label: 'notes.md' }));

    rerender(
      tree(
        <>
          <ToolPart part={call('c3', 'output-available')} />
          <ToolPart part={call('c4', 'input-streaming')} />
        </>,
      ),
    );

    expect(panel.entry).toMatchObject({ kind: 'asset', id: 'notes' });
    expect(screen.getAllByRole('button', { name: 'Open browser' })).toHaveLength(2);
  });

  it("titles a call reopened from the URL with the tool's label, not its call id", () => {
    window.history.replaceState(null, '', '/admin/chats/1?panel=tool%3Acall_abc123');

    renderChat(<ToolPart part={call('call_abc123', 'output-available')} />, true);

    expect(panel.entry).toMatchObject({ kind: 'tool', id: 'call_abc123' });
    expect(within(chatPanel()).queryByText('call_abc123')).toBeNull();
    expect(within(chatPanel()).getByText('browser')).toBeTruthy();
  });

  it('shows a notice for a tool call the chat no longer has', () => {
    renderChat(null, true);

    act(() => void panel.open({ id: 'gone', kind: 'tool', label: 'browser' }));

    expect(within(chatPanel()).getByText("This tool call isn't in this chat.")).toBeTruthy();
  });

  it('forgets a call once its card is gone, unless the panel shows it', () => {
    const { rerender } = renderChat(
      <>
        <ToolPart part={call('c1', 'output-available')} />
        <ToolPart part={call('c2', 'output-available')} />
      </>,
      true,
    );

    act(() => void panel.open({ id: 'c2', kind: 'tool', label: 'Browser' }));

    rerender(
      <ChatProvider
        adapter={adapter}
        toolRenderers={[{ kind: 'browser', render: Browser, panel: true }]}
      >
        <ChatShell panel={<ChatPanel />}>
          <Capture />
        </ChatShell>
      </ChatProvider>,
    );

    expect(within(chatPanel()).getByText('panel https://frogbot.ai output-available')).toBeTruthy();

    act(() => void panel.open({ id: 'c1', kind: 'tool', label: 'Browser' }));

    expect(within(chatPanel()).getByText("This tool call isn't in this chat.")).toBeTruthy();

    act(() => void panel.open({ id: 'c2', kind: 'tool', label: 'Browser' }));

    expect(within(chatPanel()).getByText("This tool call isn't in this chat.")).toBeTruthy();
  });

  it('keeps tools without panel as plain cards', () => {
    render(
      <ChatProvider adapter={adapter} toolRenderers={[{ kind: 'browser', render: Browser }]}>
        <ToolPart part={call('c5', 'input-available')} />
      </ChatProvider>,
    );

    expect(screen.getByText('undefined https://frogbot.ai input-available')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open browser' })).toBeNull();
  });
});

describe('tool views keep the card in step', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  function Dismissable({ dismiss, placement }: ToolRendererProps) {
    return dismiss ? (
      <button onClick={() => void dismiss()} type="button">
        {`Dismiss ${placement}`}
      </button>
    ) : (
      <p>{`No dismiss ${placement}`}</p>
    );
  }

  const tree = (children: ReactNode, panelMode: ToolRenderer['panel'], actions?: ToolActions) => (
    <ChatProvider
      adapter={adapter}
      toolRenderers={[{ kind: 'browser', render: Dismissable, panel: panelMode }]}
    >
      <ChatShell panel={<ChatPanel />}>
        <Capture />
        <ToolActionsContext value={actions}>{children}</ToolActionsContext>
      </ChatShell>
    </ChatProvider>
  );

  const actions = (dismissToolCall: ToolActions['dismissToolCall']): ToolActions => ({
    addToolOutput: () => Promise.resolve(),
    dismissToolCall,
    pendingToolCallIds: new Set(['c2']),
  });

  it("calls the card's current dismiss from the panel, not the first one", () => {
    const part = call('c2', 'input-available');
    const first = vi.fn(() => Promise.resolve());
    const second = vi.fn(() => Promise.resolve());
    const { rerender } = render(tree(<ToolPart part={part} />, true, actions(first)));

    act(() => void panel.open({ id: 'c2', kind: 'tool', label: 'browser' }));
    rerender(tree(<ToolPart part={part} />, true, actions(second)));
    fireEvent.click(within(chatPanel()).getByRole('button', { name: 'Dismiss panel' }));

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith('c2');
  });

  it('gives the panel dismiss once the card gets it', () => {
    const part = call('c2', 'input-available');
    const dismiss = vi.fn(() => Promise.resolve());
    const { rerender } = render(tree(<ToolPart part={part} />, true, actions(undefined)));

    act(() => void panel.open({ id: 'c2', kind: 'tool', label: 'browser' }));

    expect(within(chatPanel()).getByText('No dismiss panel')).toBeTruthy();

    rerender(tree(<ToolPart part={part} />, true, actions(dismiss)));
    fireEvent.click(within(chatPanel()).getByRole('button', { name: 'Dismiss panel' }));

    expect(dismiss).toHaveBeenCalledWith('c2');
  });

  it("doesn't reopen an 'auto' call the person closed when its card mounts again", () => {
    const { rerender } = render(
      tree(<ToolPart key="first" part={call('c1', 'input-available')} />, 'auto'),
    );

    expect(panel.entry).toMatchObject({ kind: 'tool', id: 'c1' });

    act(() => panel.close());

    expect(panel.entry).toBeUndefined();

    rerender(tree(<ToolPart key="again" part={call('c1', 'input-available')} />, 'auto'));

    expect(panel.entry).toBeUndefined();
  });
});
