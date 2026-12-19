import { act, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { OpenRecordToolRender } from '../../../../packages/ui/src/chat/open-record-tool';
import { useToolViews } from '../../../../packages/ui/src/chat/panel/tool-views';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import type { ToolPartValue } from '../../../../packages/ui/src/chat/tool-registry';
import {
  type SidePanelContextValue,
  type SidePanelGuard,
  SidePanelProvider,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';

const adapter = { loadManifest: () => new Promise(() => undefined) } as never;

const pageA = { id: 'pages/1', kind: 'record', label: 'Home' };

function call(toolCallId: string, id: number): ToolPartValue {
  return {
    type: 'tool-open_record',
    toolCallId,
    state: 'input-available',
    input: { collection: 'pages', id },
  };
}

function setup({
  recordPanel = true,
  streamed = ['call-b', 'call-c'],
  send,
  rename = true,
}: {
  rename?: boolean;
  recordPanel?: boolean;
  streamed?: string[];
  send?: (output: unknown) => Promise<void>;
} = {}) {
  const panel: { current?: SidePanelContextValue } = {};
  const store: { current?: ReturnType<typeof useToolViews> } = {};
  const answers: unknown[] = [];
  const addToolOutput = vi.fn(
    send ??
      ((output: unknown) => {
        answers.push(output);

        return Promise.resolve();
      }),
  );

  function Probe() {
    const views = useToolViews();
    const sidePanel = useSidePanel();
    const entry = sidePanel?.entry;

    panel.current = sidePanel;
    store.current = views;

    for (const id of streamed) views?.markStreamed(id);

    useEffect(() => {
      const id = entry?.id.split('/')[1];

      if (rename && entry && entry.label === id) {
        void sidePanel?.open({ ...entry, label: `Page ${id}` });
      }
    }, [entry, sidePanel]);

    return null;
  }

  function Harness({ calls }: { calls: ToolPartValue[] }) {
    return (
      <SidePanelProvider param={false}>
        <ChatProvider
          adapter={adapter}
          recordPreview={({ collection }) => collection === 'pages'}
          {...(recordPanel ? { recordPanel: () => null } : {})}
        >
          <Probe />
          {calls.map((part) => (
            <OpenRecordToolRender key={part.toolCallId} addToolOutput={addToolOutput} part={part} />
          ))}
        </ChatProvider>
      </SidePanelProvider>
    );
  }

  const view = render(<Harness calls={[]} />);

  return {
    panel,
    store,
    answers,
    addToolOutput,
    show: (calls: ToolPartValue[]) => view.rerender(<Harness calls={calls} />),
  };
}

describe('OpenRecordToolRender', () => {
  it('switches a clean panel to the record, keeps A as Back, and answers shown', async () => {
    const { panel, answers, show } = setup();

    await act(async () => void (await panel.current!.open(pageA)));
    show([call('call-b', 2)]);

    await waitFor(() => expect(answers).toEqual([{ collection: 'pages', id: 2, status: 'shown' }]));

    expect(panel.current?.entry).toMatchObject({ id: 'pages/2', view: 'preview' });
    expect(panel.current?.parent).toMatchObject({ id: 'pages/1' });
  });

  it('holds over unsaved edits without asking and answers held, naming what stays', async () => {
    const { panel, answers, show } = setup();
    const guard = vi.fn<SidePanelGuard>((_proceed, options) => options?.held?.());

    await act(async () => void (await panel.current!.open(pageA)));
    act(() => panel.current!.setGuard(guard));
    show([call('call-b', 2)]);

    await waitFor(() =>
      expect(answers).toEqual([
        {
          collection: 'pages',
          id: 2,
          status: 'held',
          reason: 'unsaved-changes',
          showing: 'Home',
        },
      ]),
    );

    expect(guard).toHaveBeenCalledWith(expect.any(Function), {
      ask: false,
      held: expect.any(Function),
    });
    expect(panel.current?.entry).toMatchObject({ id: 'pages/1' });
  });

  it('cuts a long title of the record that stays to what the answer takes', async () => {
    const { panel, answers, show } = setup();

    await act(async () => void (await panel.current!.open({ ...pageA, label: 'A'.repeat(300) })));
    act(() => panel.current!.setGuard((_proceed, options) => options?.held?.()));
    show([call('call-b', 2)]);

    await waitFor(() => expect(answers).toHaveLength(1));

    expect(answers[0]).toMatchObject({ status: 'held', showing: 'A'.repeat(200) });
  });

  it('answers every call once, in order, and ends on the last', async () => {
    const { panel, answers, addToolOutput, show } = setup();
    const calls = [call('call-b', 2), call('call-c', 3)];

    show(calls);
    await waitFor(() => expect(answers).toHaveLength(2));
    show(calls);

    expect(addToolOutput).toHaveBeenCalledTimes(2);
    expect(answers).toEqual([
      { collection: 'pages', id: 2, status: 'shown' },
      { collection: 'pages', id: 3, status: 'shown' },
    ]);
    expect(panel.current?.entry).toMatchObject({ id: 'pages/3' });
    expect(panel.current?.parent).toMatchObject({ id: 'pages/2', label: 'Page 2' });
  });

  it('keeps the title of the record already shown when the agent opens it again', async () => {
    const { panel, answers, show } = setup();

    await act(async () => void (await panel.current!.open({ ...pageA, label: 'Pricing page' })));
    show([call('call-b', 1)]);

    await waitFor(() => expect(answers).toEqual([{ collection: 'pages', id: 1, status: 'shown' }]));

    expect(panel.current?.entry).toMatchObject({ id: 'pages/1', label: 'Pricing page' });
  });

  it('answers unreadable when the panel could not load the record', async () => {
    const { panel, store, answers, show } = setup({ rename: false });

    await act(async () => void (await panel.current!.open(pageA)));
    show([call('call-b', 2)]);

    await waitFor(() => expect(panel.current?.entry).toMatchObject({ id: 'pages/2' }));
    act(() => store.current!.failRecord('pages/2'));

    await waitFor(() =>
      expect(answers).toEqual([
        { collection: 'pages', id: 2, status: 'unavailable', reason: 'unreadable' },
      ]),
    );
  });

  it('still answers when opening the record throws', async () => {
    const { panel, answers, show } = setup();

    await act(async () => void (await panel.current!.open(pageA)));

    act(() =>
      panel.current!.setGuard(() => {
        throw new Error('guard broke');
      }),
    );

    show([call('call-b', 2)]);

    await waitFor(() =>
      expect(answers).toEqual([
        { collection: 'pages', id: 2, status: 'unavailable', reason: 'no-panel' },
      ]),
    );
  });

  it('lets a later render answer again when sending the answer failed', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const { show } = setup({ send });

    show([call('call-b', 2)]);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await act(() => Promise.resolve());
    show([call('call-b', 2)]);

    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    expect(send).toHaveBeenLastCalledWith({ collection: 'pages', id: 2, status: 'shown' });
  });

  it('opens nothing for a call it found on load, and answers not-live so the turn goes on', async () => {
    const { panel, answers, show } = setup({ streamed: [] });

    show([call('call-b', 2)]);

    await waitFor(() =>
      expect(answers).toEqual([
        { collection: 'pages', id: 2, status: 'unavailable', reason: 'not-live' },
      ]),
    );

    expect(panel.current?.entry).toBeUndefined();
  });

  it('answers no-panel in a chat without a record panel', async () => {
    const { answers, show } = setup({ recordPanel: false });

    show([call('call-b', 2)]);

    await waitFor(() =>
      expect(answers).toEqual([
        { collection: 'pages', id: 2, status: 'unavailable', reason: 'no-panel' },
      ]),
    );
  });

  it('draws nothing and answers nothing once the call has an answer, or without a way to answer', async () => {
    const { answers, show } = setup();
    const done = { ...call('call-b', 2), state: 'output-available', output: {} } as ToolPartValue;
    const { container } = render(<OpenRecordToolRender part={call('call-c', 3)} />);

    show([done]);

    await act(() => Promise.resolve());

    expect(answers).toEqual([]);
    expect(container.innerHTML).toBe('');
  });
});
