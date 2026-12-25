import type { ChatDetail } from '@frogbotai/protocol';

import type { AgentProfile } from '../agents/types.js';

export type SanitizedChatConfig =
  | { enabled: false }
  | {
      enabled: true;
      chatsSlug: string;
      messagesSlug: string;
      assetsSlug: string;
      /** The hidden collection that stores artifacts; set when an agent has `artifacts`. */
      artifactsSlug?: string;
    };

export type ManifestResponse = {
  ai: {
    /** `stream`: the model transcribes live audio, so the mic shows words as they are spoken. */
    transcribe: { model: string; stream: boolean; language?: string } | false;
    speak: { model: string; voice?: string } | false;
  };
  chat: SanitizedChatConfig;
  files?: { slug: string };
  agents: { slug: string; profile?: AgentProfile }[];
  /** The detail level the user picked in the chat. */
  detail?: ChatDetail;
};
