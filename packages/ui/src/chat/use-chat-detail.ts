'use client';

import type { ChatDetail } from '@frogbotai/protocol';
import { useState } from 'react';

import type { ChatPlatformAdapter } from './adapter.js';
import { resolveChatDetail } from './part-runs.js';

export type UseChatDetailOptions = {
  adapter: ChatPlatformAdapter;
  /** The person's saved pick, from the manifest. */
  saved?: ChatDetail;
  /** The agent's `chat.detail`. */
  agentDefault?: ChatDetail;
  /** Summaries that came with loaded messages. */
  loaded?: Readonly<Record<string, string>>;
};

const picks = new WeakMap<ChatPlatformAdapter, ChatDetail>();

function isSummary(data: unknown): data is { key: string; text: string } {
  const { key, text } = (data ?? {}) as Record<string, unknown>;

  return typeof key === 'string' && typeof text === 'string';
}

/** The chat's detail level and run summaries, with the person's pick saved through the adapter. */
export function useChatDetail({ adapter, saved, agentDefault, loaded }: UseChatDetailOptions) {
  const [picked, setPicked] = useState(() => picks.get(adapter) ?? saved);
  const [streamed, setStreamed] = useState<Record<string, string>>({});

  const level = resolveChatDetail({ picked, agentDefault });
  const summaries = { ...loaded, ...streamed };

  const pick = (next: ChatDetail) => {
    picks.set(adapter, next);
    setPicked(next);

    void adapter.saveDetail?.(next).catch(() => {
      if (picks.get(adapter) === next) picks.delete(adapter);
    });
  };

  const receive = (part: { type: string; data?: unknown }) => {
    if (part.type !== 'data-summary' || !isSummary(part.data)) return;

    const { key, text } = part.data;

    setStreamed((current) => ({ ...current, [key]: text }));
  };

  return { level, summaries, pick, receive };
}
