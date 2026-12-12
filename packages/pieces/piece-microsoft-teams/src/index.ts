import {
  microsoftClouds,
  type MicrosoftEnvironment,
  microsoftEnvironment,
  microsoftOAuth,
} from '@frogbotai/piece-microsoft';
import {
  definePiece,
  findUserByEmail,
  type PieceChannel,
  type PieceOAuthRecipe,
} from 'frogbot/pieces';
import { z } from 'zod';

import { microsoftTeamsActionDefinitions } from './actions.js';
import { FrogBotTeamsAdapter } from './adapter.js';
import { createMicrosoftTeamsClient } from './client.js';
import { microsoftTeamsAuth, microsoftTeamsOptions, microsoftTeamsScopes } from './config.js';
import { teamsQuestions } from './questions/index.js';
import { microsoftTeamsTriggerDefinitions } from './triggers.js';
import { microsoftTeamsWebhook } from './webhook.js';

export const microsoftTeamsActions = [
  'createChannel',
  'sendChannelMessage',
  'sendChatMessage',
  'replyToChannelMessage',
  'createChatAndSendMessage',
  'createPrivateChannel',
  'getChatMessage',
  'deleteChatMessage',
  'getChannelMessage',
  'findChannel',
  'findTeamMember',
  'getMeetingTranscript',
  'getMeetingRecording',
  'customApiCall',
];
export const microsoftTeamsTriggers = [
  'channelMessageCreated',
  'channelCreated',
  'chatCreated',
  'chatMessageCreated',
  'messageReceived',
  'messageReactionReceived',
  'cardActionReceived',
  'conversationUpdated',
  'installationUpdated',
  'dialogOpened',
  'dialogSubmitted',
];
export { microsoftTeamsScopes };

export function defineMicrosoftTeams(environment?: MicrosoftEnvironment) {
  const settings = microsoftEnvironment.parse(environment ?? {});
  const cloud: { loginHost: string; graphUrl: string } = microsoftClouds[settings.cloud];
  const recipe = microsoftOAuth(settings);
  const environmentAuth = microsoftTeamsAuth.extend({
    cloud: z.literal(cloud.loginHost).default(cloud.loginHost),
    tenantId: z.literal(settings.tenantId).default(settings.tenantId),
  });

  const oauth = {
    ...recipe,
    scopes: {
      catalog: microsoftTeamsScopes,
      defaults: [
        'openid',
        'email',
        'profile',
        'Channel.Create',
        'Channel.ReadBasic.All',
        'ChannelMessage.Send',
        'Team.ReadBasic.All',
        'Chat.ReadWrite',
        'ChannelMessage.Read.All',
        'TeamMember.Read.All',
        'User.ReadBasic.All',
        'Presence.Read.All',
        'OnlineMeetingTranscript.Read.All',
        'OnlineMeetingRecording.Read.All',
      ],
      required: recipe.scopes.required,
    },
    toAuth: ({ tokens }) => ({
      accessToken: tokens.access_token ?? '',
      cloud: cloud.loginHost,
      tenantId: settings.tenantId,
    }),
  } satisfies PieceOAuthRecipe<
    z.output<typeof environmentAuth>,
    ReturnType<typeof createMicrosoftTeamsClient>
  >;

  const channel = {
    adapter({ auth, options }) {
      if (!auth.appId || !auth.appPassword) {
        throw new Error(
          'Microsoft Teams channels require Azure Bot appId and appPassword credentials.',
        );
      }

      if (options.botAppType === 'SingleTenant' && !options.botTenantId) {
        throw new Error('Single-tenant Microsoft Teams bots require a botTenantId option.');
      }

      return new FrogBotTeamsAdapter({
        appId: auth.appId,
        appPassword: auth.appPassword,
        appType: options.botAppType,
        appTenantId: options.botTenantId,
        apiUrl: options.botApiUrl,
        userName: options.botUsername,
      });
    },
    async identity({ author, req }) {
      const email = z.email().safeParse(author.email?.trim().toLowerCase());

      if (!email.success) return null;

      return findUserByEmail(req, email.data);
    },
    questions: teamsQuestions,
  } satisfies PieceChannel<
    z.output<typeof environmentAuth>,
    z.output<typeof microsoftTeamsOptions>,
    ReturnType<typeof createMicrosoftTeamsClient>
  >;

  return definePiece({
    slug: 'microsoft-teams',
    label: 'Microsoft Teams',
    icon: 'brand-microsoft',
    admin: {
      description: 'Manage Teams channels, chats, messages, meetings, and bot activities',
      group: 'Communication',
    },
    auth: environmentAuth,
    options: microsoftTeamsOptions,
    client: createMicrosoftTeamsClient,
    oauth,
    webhook: microsoftTeamsWebhook,
    channel,
    actions: microsoftTeamsActionDefinitions,
    triggers: microsoftTeamsTriggerDefinitions,
  });
}

export const createMicrosoftTeams = defineMicrosoftTeams();
