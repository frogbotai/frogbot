import { describe, expect, it, vi } from 'vitest';

import { parseMarkdown } from '../../../../packages/frogbot/node_modules/chat/dist/index.js';
import { DiscordFormatConverter } from '../../../../packages/pieces/piece-discord/node_modules/@chat-adapter/discord/dist/index.js';
import { FrogBotTeamsAdapter } from '../../../../packages/pieces/piece-microsoft-teams/src/adapter.js';
import { botAppId, botAppPassword } from './teamsFixtures.js';

vi.mock('frogbot/pieces', () => import('../../../../packages/frogbot/src/exports/pieces.js'));

const reply = '> first line\n> second line\n>\n> para two\n\nafter';

describe('a quoted agent reply', () => {
  it('keeps every line inside the quote on Discord and Teams', () => {
    const teams = new FrogBotTeamsAdapter({
      appId: botAppId,
      appPassword: botAppPassword,
      userName: 'FrogBot',
    });

    expect(new DiscordFormatConverter().fromMarkdown(reply)).toBe(
      '> first line\n> second line\n> \n> para two\n\nafter',
    );
    expect(teams.renderFormatted(parseMarkdown(reply))).toBe(
      '> first line\n> second line\n>\n> para two\n\nafter',
    );
  });
});
