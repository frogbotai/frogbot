import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import {
  checkpointMessage,
  checkpointText,
} from '../../../../../packages/frogbot/src/chat/compaction/checkpoint.js';
import { splitHistory } from '../../../../../packages/frogbot/src/chat/compaction/split.js';

function message(id: string, role: UIMessage['role'], chars = 400): UIMessage {
  return { id, role, parts: [{ type: 'text', text: 'x'.repeat(chars) }] };
}

const history = [
  message('u1', 'user'),
  message('a1', 'assistant'),
  message('u2', 'user'),
  message('a2', 'assistant'),
  message('u3', 'user'),
  message('a3', 'assistant'),
];

const ids = (messages: UIMessage[]) => messages.map(({ id }) => id);

describe('splitHistory', () => {
  it('keeps the newest messages within keep, starting at a user message', () => {
    const split = splitHistory({ messages: history }, 300);

    expect(ids(split.older)).toEqual(['u1', 'a1']);
    expect(ids(split.kept)).toEqual(['u2', 'a2', 'u3', 'a3']);
    expect(split.keepFrom).toBe('u2');
  });

  it('keeps the latest exchange when it alone is over keep', () => {
    const split = splitHistory({ messages: history }, 10);

    expect(ids(split.kept)).toEqual(['u3', 'a3']);
    expect(split.keepFrom).toBe('u3');
  });

  it('keeps only the latest exchange when everything fits, so there is something to summarize', () => {
    const split = splitHistory({ messages: history }, 100_000);

    expect(ids(split.older)).toEqual(['u1', 'a1', 'u2', 'a2']);
    expect(split.keepFrom).toBe('u3');
  });

  it.each([0, 100, 100_000])('keeps all inputs of the newest turn together at keep %i', (keep) => {
    const reports = [message('api', 'user'), message('web', 'user'), message('owner', 'user')];
    const split = splitHistory({ messages: [...history, ...reports] }, keep);

    expect(split.older).toEqual(history);
    expect(split.keepFrom).toBe('api');
    expect(split.kept).toEqual(reports);
  });

  it('does not summarize the first input in a turn that has no previous exchange', () => {
    const reports = [message('api', 'user'), message('web', 'user')];

    expect(splitHistory({ messages: reports }, 10)).toEqual({ older: [], kept: reports });
  });

  it('keeps a reply with its tool calls after the user message', () => {
    const tool = {
      id: 'a2',
      role: 'assistant',
      parts: [
        {
          type: 'tool-lookup',
          toolCallId: 'call-1',
          state: 'output-available',
          input: { topic: 'frogs' },
          output: 'y'.repeat(4_000),
        },
      ],
    } as UIMessage;

    const split = splitHistory(
      { messages: [...history.slice(0, 3), tool, ...history.slice(4)] },
      300,
    );

    expect(split.keepFrom).toBe('u3');
    expect(ids(split.older)).toEqual(['u1', 'a1', 'u2', 'a2']);
  });

  it('puts the previous checkpoint first in the summarized messages', () => {
    const checkpoint = checkpointMessage({ id: 'part-1', summary: '## Objective\n- Earlier.' });
    const split = splitHistory({ checkpoint, messages: history }, 300);

    expect(ids(split.older)).toEqual(['checkpoint-part-1', 'u1', 'a1']);
  });

  it('has nothing to compact with a single exchange', () => {
    const checkpoint = checkpointMessage({ id: 'part-1', summary: 'Earlier.' });

    expect(splitHistory({ checkpoint, messages: history.slice(0, 2) }, 10)).toEqual({
      older: [],
      kept: history.slice(0, 2),
    });
  });
});

describe('checkpointText', () => {
  it('separates the old decision from later corrections after the summary', () => {
    const text = checkpointText('Awaiting the original owner.');
    const guidance = text.indexOf('latest user update');

    expect(guidance).toBeGreaterThan(text.indexOf('</summary>'));
    expect(guidance).toBeLessThan(text.indexOf('</conversation-checkpoint>'));
  });

  it('gives the model the checkpoint as one user message', () => {
    expect(checkpointMessage({ id: 'part-1', summary: 'Earlier.' })).toEqual({
      id: 'checkpoint-part-1',
      role: 'user',
      parts: [{ type: 'text', text: checkpointText('Earlier.') }],
    });
  });
});
