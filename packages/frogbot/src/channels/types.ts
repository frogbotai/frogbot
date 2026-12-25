import type { ChannelThreadReference as ProtocolChannelThreadReference } from '@frogbotai/protocol';
import type { Adapter, Author, SerializedMessage, SerializedThread } from 'chat';

import type { AgentInstance } from '../agents/types.js';
import type { DocID } from '../collections/config/types.js';
import type { PieceInstance } from '../pieces/types.js';
import type { ChannelChat } from './chat.js';
import type { QuestionStore } from './questions/createQuestionStore.js';
import type { PieceChannelQuestions } from './questions/types.js';

export type ChannelContext = {
  piece: string;
  threadId: string;
  author: {
    id: string;
    username?: string;
    name?: string;
  };
};

export type ChannelConversationIdentity = {
  agent: string;
  piece: string;
  account: string;
  kind: string;
  peer: string;
  parent?: string;
  thread?: string;
};

export type ChannelThreadReference = ProtocolChannelThreadReference<
  Omit<SerializedThread, 'currentMessage'>
>;

export type ChannelBinding = {
  adapter: Adapter;
  chat: ChannelChat;
  instance: PieceInstance;
} & (
  | { kind: 'conversation'; agent: AgentInstance; questions?: ChannelQuestionsBinding }
  | { kind: 'ingress' }
);

export type ChannelConversationBinding = Extract<ChannelBinding, { kind: 'conversation' }>;

export type ChannelQuestionsBinding = {
  hooks: PieceChannelQuestions;
  store: QuestionStore;
};

export type ChannelTask = { thread: SerializedThread } & (
  | { kind: 'message'; message: SerializedMessage }
  | { kind: 'continue'; chatId: DocID; responder: Author }
  | { kind: 'promote'; chatId: DocID }
  | { kind: 'update'; chatId: DocID; toolCallId: string; revision: number }
);

/** A queued task, with the agent and account whose channel runs it. */
export type ChannelTaskInput = ChannelTask & { agentSlug: string; instanceSlug: string };
