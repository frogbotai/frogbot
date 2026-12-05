'use client';

import type { ChatDetail } from '@frogbotai/protocol';
import { useState } from 'react';

import { resolveChatDetail } from './part-runs.js';

export type UseChatDetailOptions = {
  /** The `detail` prop on `<Chat>`. */
  detail?: ChatDetail;
  /** The `detail` prop on `<ChatProvider>`. */
  providerDetail?: ChatDetail;
  /** The agent's `chat.detail`. */
  agentDefault?: ChatDetail;
  /** Summaries that came with loaded messages. */
  loaded?: Readonly<Record<string, string>>;
};

function isSummary(data: unknown): data is { key: string; text: string } {
  const { key, text } = (data ?? {}) as Record<string, unknown>;

  return typeof key === 'string' && typeof text === 'string';
}

/** The chat's detail level, set in code, and the summaries of its folded runs. */
export function useChatDetail({
  detail,
  providerDetail,
  agentDefault,
  loaded,
}: UseChatDetailOptions) {
  const [streamed, setStreamed] = useState<Record<string, string>>({});

  const level = resolveChatDetail({ detail, providerDetail, agentDefault });
  const summaries = { ...loaded, ...streamed };

  const receive = (part: { type: string; data?: unknown }) => {
    if (part.type !== 'data-summary' || !isSummary(part.data)) return;

    const { key, text } = part.data;

    setStreamed((current) => ({ ...current, [key]: text }));
  };

  return { level, summaries, receive };
}
