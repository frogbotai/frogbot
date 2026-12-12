import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { documentArtifact } from '../../../../packages/frogbot/src/artifacts/document.js';
import {
  ARTIFACT_MODES_CONTEXT_KEY,
  newestUserMessage,
  recordArtifactModes,
  resolveArtifactMode,
} from '../../../../packages/frogbot/src/artifacts/mode.js';
import { withArtifactTools } from '../../../../packages/frogbot/src/artifacts/sanitize.js';
import type { AnyArtifactKind } from '../../../../packages/frogbot/src/artifacts/types.js';
import type { FrogBotRequest } from '../../../../packages/frogbot/src/types/request.js';
import { panelContextText } from '../../../../packages/frogbot/src/uploads/contextParts.js';

function message(role: 'user' | 'assistant', data?: Record<string, unknown>): UIMessage {
  return {
    id: Math.random().toString(36),
    role,
    parts: data ? [{ type: 'data-panel-context', data }] : [{ type: 'text', text: 'hi' }],
  };
}

function request(saved?: string): FrogBotRequest {
  return {
    context: {},
    user: saved === undefined ? undefined : { id: 1, collection: 'users' },
    frogbot: { find: () => Promise.resolve({ docs: saved ? [{ value: saved }] : [] }) },
  } as unknown as FrogBotRequest;
}

describe('artifact modes', () => {
  it('records the mode the newest user message sent, per artifact', () => {
    const req = request();
    const messages = [
      message('user', { kind: 'artifact', id: 'artifact:7', mode: 'viewing' }),
      message('assistant'),
      message('user', { kind: 'artifact', id: 'artifact:7', mode: 'suggesting' }),
    ];

    recordArtifactModes(req, newestUserMessage(messages));

    expect(req.context[ARTIFACT_MODES_CONTEXT_KEY]).toEqual({ 7: 'suggesting' });
  });

  it('ignores a newest message without a mode, rather than reuse an older one', () => {
    const req = request();
    const messages = [
      message('user', { kind: 'artifact', id: 'artifact:7', mode: 'suggesting' }),
      message('user'),
    ];

    recordArtifactModes(req, newestUserMessage(messages));

    expect(req.context[ARTIFACT_MODES_CONTEXT_KEY]).toBeUndefined();
  });

  it('resolves the sent mode, then the saved one, then the first; an unknown slug is the first', async () => {
    const sent = request('viewing');

    sent.context[ARTIFACT_MODES_CONTEXT_KEY] = { 7: 'suggesting' };

    expect((await resolveArtifactMode({ req: sent, kind: documentArtifact, id: 7 }))?.slug).toBe(
      'suggesting',
    );
    expect(
      (await resolveArtifactMode({ req: request('viewing'), kind: documentArtifact, id: 7 }))?.slug,
    ).toBe('viewing');
    expect(
      (await resolveArtifactMode({ req: request(), kind: documentArtifact, id: 7 }))?.slug,
    ).toBe('editing');
    expect(
      (await resolveArtifactMode({ req: request('gone'), kind: documentArtifact, id: 7 }))?.slug,
    ).toBe('editing');
  });

  it('adds an artifact mode to the model text, and only for artifacts', () => {
    expect(panelContextText({ kind: 'artifact', id: '7', label: 'Plan', mode: 'suggesting' })).toBe(
      'Open in the side panel: {"kind":"artifact","id":"artifact:7","label":"Plan","mode":"suggesting"}',
    );
    expect(
      panelContextText({ kind: 'file', id: '7', label: 'F', mode: 'suggesting' }),
    ).not.toContain('mode');
  });

  it('refuses a suggesting mode on a kind whose content is not text, and malformed modes', () => {
    const base = {
      slug: 'chart',
      label: 'Chart',
      component: './Chart#Chart',
      content: z.object({ points: z.array(z.number()) }),
      instructions: 'A chart.',
    };

    const check = (modes: unknown) => () =>
      withArtifactTools({
        artifacts: [{ ...base, modes } as unknown as AnyArtifactKind],
        slug: 'a',
        tools: undefined,
      });

    expect(check([{ slug: 'suggesting', label: 'S', edits: 'suggest' }])).toThrow(/text content/);
    expect(check([{ slug: 'viewing', label: 'V', edits: 'none' }])).not.toThrow();
    expect(check([])).toThrow(/non-empty/);
    expect(
      check([
        { slug: 'a', label: 'A' },
        { slug: 'a', label: 'B' },
      ]),
    ).toThrow(/two modes/);
    expect(check([{ slug: 'a', label: 'A', edits: 'maybe' }])).toThrow(
      /'direct', 'suggest' or 'none'/,
    );
  });
});
