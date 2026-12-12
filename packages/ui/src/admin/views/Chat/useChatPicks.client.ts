'use client';

import type { ChatManifest } from '@frogbotai/protocol';
import { usePreferences } from '@payloadcms/ui';
import { useEffect, useRef, useState } from 'react';

import { type ChatPicks, readChatPicks, rememberReasoning } from './chatPicks.js';
import type { ChatViewSelection } from './ChatView.client.js';

const chatPicksPreference = 'frogbot-chat-picks';

type UseChatPicksArgs = {
  chatId: string | number | undefined;
  initialAgent: string;
  initialSelection: ChatViewSelection | undefined;
  lockedAgent: boolean;
  manifest: ChatManifest | null | undefined;
  setSelectedAgent: (agent: string) => void;
};

/**
 * The person's saved agent, model and effort picks: loaded once the manifest arrives, and saved on
 * each change. A page locked to one agent never saves that agent as the pick for New chat.
 */
export function useChatPicks({
  chatId,
  initialAgent,
  initialSelection,
  lockedAgent,
  manifest,
  setSelectedAgent,
}: UseChatPicksArgs) {
  const { getPreference, setPreference } = usePreferences();
  const [selectedModel, setSelectedModel] = useState<string>();
  const [reasoningByModel, setReasoningByModel] = useState<Record<string, string>>({});
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [savedAgent, setSavedAgent] = useState<string>();

  const manifestRef = useRef(manifest);

  useEffect(() => {
    manifestRef.current = manifest;
  }, [manifest]);

  const hasManifest = Boolean(manifest);

  useEffect(() => {
    if (!hasManifest) return;

    let current = true;

    void getPreference<unknown>(chatPicksPreference).then((value) => {
      const loaded = manifestRef.current;

      if (!current || !loaded) return;

      const preference = readChatPicks(loaded.pickers === false ? undefined : value);
      const preferredAgent = loaded.agents.find(
        ({ slug, hidden }) => slug === preference.agent && !hidden,
      );

      const nextAgent =
        chatId === undefined && !lockedAgent
          ? (preferredAgent?.slug ?? loaded.defaultAgent)
          : initialAgent;

      const nextEntry = loaded.agents.find(({ slug }) => slug === nextAgent);
      const offers = (model: string | undefined) =>
        nextEntry?.models.some((option) => option === model) ?? false;

      const chatSelection =
        chatId !== undefined && offers(initialSelection?.model) ? initialSelection : undefined;

      setSelectedAgent(nextAgent);
      setSavedAgent(preferredAgent?.slug);

      setSelectedModel(
        chatSelection?.model ?? (offers(preference.model) ? preference.model : undefined),
      );

      setReasoningByModel(
        chatSelection
          ? rememberReasoning(preference.reasoning, chatSelection.model, chatSelection.reasoning)
          : preference.reasoning,
      );

      setPreferencesLoaded(true);
    });

    return () => {
      current = false;
    };
  }, [
    chatId,
    getPreference,
    hasManifest,
    initialAgent,
    initialSelection,
    lockedAgent,
    setSelectedAgent,
  ]);

  const savePicks = (picks: ChatPicks) => {
    void setPreference<ChatPicks>(
      chatPicksPreference,
      lockedAgent
        ? { ...picks, agent: savedAgent ?? manifest?.defaultAgent ?? picks.agent }
        : picks,
    );
  };

  return {
    preferencesLoaded,
    reasoningByModel,
    savePicks,
    selectedModel,
    setReasoningByModel,
    setSelectedModel,
  };
}
