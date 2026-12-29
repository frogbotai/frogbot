import type { UIMessage, UIMessageChunk } from 'ai';
import { describe, expect, it } from 'vitest';

import { INTERRUPTED_TOOL_ERROR } from '../../../../../packages/frogbot/src/chat/turn/messages.js';
import { resumeMessage } from '../../../../../packages/frogbot/src/chat/turn/resumeMessage.js';

const messageId = 'reply-1';

const firstStep: UIMessageChunk[] = [
  { type: 'start', messageId },
  { type: 'start-step' },
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: 'Looking.' },
  { type: 'text-end', id: 't1' },
  { type: 'tool-input-start', toolCallId: 'call-1', toolName: 'read_notes' },
  { type: 'tool-input-available', toolCallId: 'call-1', toolName: 'read_notes', input: {} },
  { type: 'tool-output-available', toolCallId: 'call-1', output: 'Members only' },
  { type: 'finish-step' },
];

const saved: UIMessage = {
  id: messageId,
  role: 'assistant',
  parts: [
    { type: 'step-start' },
    { type: 'text', text: 'Looking.', state: 'done' },
    {
      type: 'tool-read_notes',
      toolCallId: 'call-1',
      state: 'output-available',
      input: {},
      output: 'Members only',
    },
  ],
};

function cutStep(toolName: string, toolCallId = 'call-2'): UIMessageChunk[] {
  return [
    { type: 'start-step' },
    { type: 'text-start', id: 't2' },
    { type: 'text-delta', id: 't2', delta: 'Running it' },
    { type: 'tool-input-start', toolCallId, toolName },
    { type: 'tool-input-available', toolCallId, toolName, input: { ticket: 'T-1' } },
  ];
}

const kinds: Record<string, 'client' | 'resumable' | 'server'> = {
  read_notes: 'server',
  close_ticket: 'server',
  run_command: 'resumable',
  ask: 'client',
};

const toolKind = (name: string) => kinds[name] ?? 'server';

function part(message: UIMessage | undefined, toolCallId: string) {
  return message?.parts.find(
    (candidate) => 'toolCallId' in candidate && candidate.toolCallId === toolCallId,
  );
}

describe('resumeMessage', () => {
  it('rebuilds a finished step the log has and the stored reply lacks, whole', async () => {
    const secondStep: UIMessageChunk[] = [
      { type: 'start-step' },
      { type: 'tool-input-start', toolCallId: 'call-3', toolName: 'read_notes' },
      { type: 'tool-input-available', toolCallId: 'call-3', toolName: 'read_notes', input: {} },
      { type: 'tool-output-available', toolCallId: 'call-3', output: 'Staff only' },
      { type: 'finish-step' },
    ];

    for (const message of [saved, undefined]) {
      const resumed = await resumeMessage({
        message,
        messageId,
        chunks: [...firstStep, ...secondStep],
        toolKind,
      });

      expect(resumed.repairs).toEqual([]);
      expect(resumed.message?.parts.filter(({ type }) => type === 'step-start')).toHaveLength(2);
      expect(part(resumed.message, 'call-1')).toMatchObject({ state: 'output-available' });
      expect(part(resumed.message, 'call-3')).toMatchObject({
        state: 'output-available',
        output: 'Staff only',
      });
    }
  });

  it('drops a step cut off mid model call, so the call runs again', async () => {
    const resumed = await resumeMessage({
      message: saved,
      messageId,
      chunks: [
        ...firstStep,
        { type: 'start-step' },
        { type: 'text-start', id: 't2' },
        { type: 'text-delta', id: 't2', delta: 'Half a sent' },
      ],
      toolKind,
    });

    expect(resumed.keepsCut).toBe(false);
    expect(resumed.repairs).toEqual([]);
    expect(resumed.message).toEqual(saved);
  });

  it('keeps nothing when the first step was cut off before it called a tool', async () => {
    const resumed = await resumeMessage({
      message: undefined,
      messageId,
      chunks: [{ type: 'start', messageId }, { type: 'start-step' }],
      toolKind,
    });

    expect(resumed).toEqual({
      message: undefined,
      keepsCut: false,
      repairs: [],
      logBehind: false,
    });
  });

  it('adds a call that started but that the log lost, interrupted', async () => {
    const started = [{ toolCallId: 'call-2', toolName: 'close_ticket', input: { ticket: 'T-1' } }];

    for (const lost of [[], [{ type: 'start-step' as const }], cutStep('close_ticket', 'call-9')]) {
      const resumed = await resumeMessage({
        message: saved,
        messageId,
        chunks: [...firstStep, ...lost],
        started,
        toolKind,
      });

      expect(resumed.keepsCut).toBe(true);
      expect(resumed.message?.parts.filter(({ type }) => type === 'step-start')).toHaveLength(2);
      expect(part(resumed.message, 'call-2')).toMatchObject({
        type: 'tool-close_ticket',
        state: 'output-error',
        input: { ticket: 'T-1' },
        errorText: INTERRUPTED_TOOL_ERROR,
      });
    }
  });

  it('ignores a cut step the stored reply already has, because the log stopped early', async () => {
    const resumed = await resumeMessage({
      message: saved,
      messageId,
      chunks: firstStep.slice(0, 7),
      started: [{ toolCallId: 'call-1', toolName: 'read_notes', input: {} }],
      toolKind,
    });

    expect(resumed).toEqual({ message: saved, keepsCut: false, repairs: [], logBehind: true });
  });

  it('keeps a step cut off mid tool call, with the call interrupted and the step closed', async () => {
    const resumed = await resumeMessage({
      message: saved,
      messageId,
      chunks: [...firstStep, ...cutStep('close_ticket')],
      toolKind,
    });

    expect(resumed.keepsCut).toBe(true);
    expect(resumed.repairs.map(({ type }) => type)).toEqual([
      'text-end',
      'tool-output-error',
      'finish-step',
    ]);
    expect(part(resumed.message, 'call-1')).toMatchObject({ state: 'output-available' });
    expect(part(resumed.message, 'call-2')).toMatchObject({
      state: 'output-error',
      input: { ticket: 'T-1' },
      errorText: INTERRUPTED_TOOL_ERROR,
      toolMetadata: { interrupted: true },
    });
    expect(resumed.message?.parts.filter(({ type }) => type === 'step-start')).toHaveLength(2);
    expect(resumed.message?.parts).toContainEqual(
      expect.objectContaining({ type: 'text', text: 'Running it', state: 'done' }),
    );
  });

  it('builds the reply from the log when nothing of it was saved yet', async () => {
    const resumed = await resumeMessage({
      message: undefined,
      messageId,
      chunks: [{ type: 'start', messageId }, ...cutStep('close_ticket', 'call-1')],
      toolKind,
    });

    expect(resumed.message).toMatchObject({ id: messageId, role: 'assistant' });
    expect(part(resumed.message, 'call-1')).toMatchObject({ state: 'output-error' });
  });

  it('approves a resumable call to run again with the same call id', async () => {
    const resumed = await resumeMessage({
      message: saved,
      messageId,
      chunks: [...firstStep, ...cutStep('run_command')],
      toolKind,
    });

    expect(part(resumed.message, 'call-2')).toMatchObject({
      type: 'tool-run_command',
      toolCallId: 'call-2',
      state: 'approval-responded',
      input: { ticket: 'T-1' },
      approval: { approved: true, isAutomatic: true },
    });
  });

  it('interrupts a resumable call too when the turn resumed too often', async () => {
    const resumed = await resumeMessage({
      message: saved,
      messageId,
      chunks: [...firstStep, ...cutStep('run_command')],
      toolKind,
      interruptAll: true,
    });

    expect(part(resumed.message, 'call-2')).toMatchObject({ state: 'output-error' });
  });

  it('interrupts an approved call that was running when its tool is not resumable', async () => {
    const approved: UIMessage = {
      ...saved,
      parts: [
        ...saved.parts,
        {
          type: 'tool-close_ticket',
          toolCallId: 'call-3',
          state: 'approval-responded',
          input: { ticket: 'T-2' },
          approval: { id: 'a-1', approved: true },
        },
      ],
    };

    const resumed = await resumeMessage({
      message: approved,
      messageId,
      chunks: firstStep,
      toolKind,
    });

    expect(resumed.keepsCut).toBe(false);
    expect(part(resumed.message, 'call-3')).toMatchObject({
      state: 'output-error',
      errorText: INTERRUPTED_TOOL_ERROR,
    });
  });

  it('leaves a client call waiting, and interrupts the server calls beside it', async () => {
    const resumed = await resumeMessage({
      message: saved,
      messageId,
      chunks: [
        ...firstStep,
        ...cutStep('run_command'),
        { type: 'tool-input-start', toolCallId: 'call-4', toolName: 'ask' },
        { type: 'tool-input-available', toolCallId: 'call-4', toolName: 'ask', input: {} },
      ],
      toolKind,
    });

    expect(part(resumed.message, 'call-2')).toMatchObject({ state: 'output-error' });
    expect(part(resumed.message, 'call-4')).toMatchObject({ state: 'input-available' });
  });
});
