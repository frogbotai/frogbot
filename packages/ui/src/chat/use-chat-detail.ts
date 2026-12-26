'use client';

import type { ChatDetail } from '@frogbotai/protocol';
import { useMemo, useState } from 'react';

import { resolveChatDetail } from './part-runs.js';

export type UseChatDetailOptions = {
  /** The person's pick, saved on their account page and returned by the manifest. */
  saved?: ChatDetail;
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

/** The chat's detail level and the summaries of its folded runs. */
export function useChatDetail({
  saved,
  detail,
  providerDetail,
  agentDefault,
  loaded,
}: UseChatDetailOptions) {
  const [streamed, setStreamed] = useState<Record<string, string>>({});

  const level = resolveChatDetail({ saved, detail, providerDetail, agentDefault });
  const summaries = useMemo(() => ({ ...loaded, ...streamed }), [loaded, streamed]);

  const receive = (part: { type: string; data?: unknown }) => {
    if (part.type !== 'data-summary' || !isSummary(part.data)) return;

    const { key, text } = part.data;

    setStreamed((current) => ({ ...current, [key]: text }));
  };

  return { level, summaries, receive };
}
