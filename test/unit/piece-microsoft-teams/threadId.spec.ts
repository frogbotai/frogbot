import { describe, expect, it, vi } from 'vitest';

import { FrogBotTeamsAdapter } from '../../../packages/pieces/piece-microsoft-teams/src/adapter.js';
import { botAppId, botAppPassword, teamsActivity } from '../frogbot/channels/teamsFixtures.js';

vi.mock('frogbot/pieces', () => import('../../../packages/frogbot/src/exports/pieces.js'));

const serviceUrl = 'https://smba.trafficmanager.net/amer/';

function storedThreadId(conversationId: string, type: string) {
  const b64 = (value: string) => Buffer.from(value).toString('base64url');
  const needsType = (type === 'personal') === conversationId.startsWith('19:');

  return `teams:${b64(conversationId)}:${b64(serviceUrl)}${needsType ? `:${type}` : ''}`;
}

function activity(conversation: { id: string }, team: boolean) {
  return {
    ...teamsActivity({ id: '1700', serviceUrl }),
    conversation,
    channelData: {
      tenant: { id: 'tenant-1' },
      ...(team ? { team: { id: '19:team@thread.skype' } } : {}),
    },
    text: 'hi',
  };
}

describe('Teams thread ids', () => {
  it.each([
    [
      'a classic @thread.skype channel reply chain',
      { id: '19:abc@thread.skype;messageid=1700', conversationType: 'channel', isGroup: true },
      'channel',
    ],
    [
      'a classic @thread.skype channel without an explicit type',
      { id: '19:abc@thread.skype;messageid=1700', isGroup: true },
      'channel',
    ],
    [
      'a @thread.tacv2 channel',
      { id: '19:general@thread.tacv2;messageid=1700', conversationType: 'channel', isGroup: true },
      'channel',
    ],
    [
      'a group chat',
      { id: '19:meeting@thread.v2', conversationType: 'groupChat', isGroup: true },
      'groupChat',
    ],
    ['a personal chat', { id: 'a:1personal', conversationType: 'personal' }, 'personal'],
    [
      'a personal chat with a 19: id',
      { id: '19:odd@unq.gbl.spaces', conversationType: 'personal' },
      'personal',
    ],
  ])('keeps the id FrogBot stored before chat 4.45 for %s', (_label, conversation, type) => {
    const adapter = new FrogBotTeamsAdapter({
      appId: botAppId,
      appPassword: botAppPassword,
      userName: 'FrogBot',
    });

    expect(adapter.parseMessage(activity(conversation, type === 'channel')).threadId).toBe(
      storedThreadId(conversation.id, type),
    );
  });
});
