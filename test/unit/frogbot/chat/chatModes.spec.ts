import { describe, expect, it } from 'vitest';

import type { SanitizedAIConfig } from '../../../../packages/frogbot/src/ai/types.js';
import { assertChatMode } from '../../../../packages/frogbot/src/chat/turn/selection.js';
import { sanitize } from '../../../../packages/frogbot/src/config/sanitize.js';
import type { FrogBotConfig } from '../../../../packages/frogbot/src/config/types.js';

const config = (modes: unknown): FrogBotConfig => ({
  secret: 'test-secret',
  db: {} as FrogBotConfig['db'],
  collections: [{ slug: 'users', auth: true, fields: [] }],
  ai: { providers: { openai: true }, defaultModel: 'openai/gpt-5.5', chat: { modes } } as never,
  agents: [{ slug: 'writer', instructions: 'Help' }],
});

const plan = { value: 'plan', label: 'Plan' };

describe('ai.chat.modes', () => {
  it('keeps each mode, with its icon', () => {
    const modes = [plan, { value: 'auto', label: 'Auto', icon: 'bolt' }];

    expect(sanitize(config(modes)).ai?.chat?.modes).toEqual(modes);
  });

  it.each([
    [[], '`ai.chat.modes` must be a non-empty array.'],
    [
      [{ value: '', label: 'Plan' }],
      '`ai.chat.modes[0]` must have a non-empty `value` and `label`.',
    ],
    [[plan, { ...plan, label: 'Again' }], "`ai.chat.modes[1]` repeats the value 'plan'."],
    [[{ ...plan, icon: 'nope' }], "`ai.chat.modes[0]` has an unknown icon 'nope'."],
  ])('rejects %j', (modes, message) => {
    expect(() => sanitize(config(modes))).toThrow(`[frogbot] ${message}`);
  });

  it('refuses a mode outside the list, and takes any mode when there is no list', () => {
    const listed = { chat: { modes: [plan] } } as Pick<
      SanitizedAIConfig,
      'chat'
    > as SanitizedAIConfig;

    expect(() => assertChatMode({ config: listed, mode: 'plan' })).not.toThrow();
    expect(() => assertChatMode({ config: listed, mode: undefined })).not.toThrow();
    expect(() => assertChatMode({ config: listed, mode: 'yolo' })).toThrow(
      "Mode 'yolo' is not one of this app's modes: 'plan'.",
    );
    expect(() => assertChatMode({ config: {} as SanitizedAIConfig, mode: 'yolo' })).not.toThrow();
  });
});
