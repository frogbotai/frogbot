import { describe, expect, it } from 'vitest';

import { DiscordFormatConverter } from '../../../../packages/pieces/piece-discord/node_modules/@chat-adapter/discord/dist/index.js';
import { TeamsFormatConverter } from '../../../../packages/pieces/piece-microsoft-teams/node_modules/@chat-adapter/teams/dist/index.js';

const reply = '> first line\n> second line\n>\n> para two\n\nafter';

describe('a quoted agent reply', () => {
  it('keeps every line inside the quote on Discord and Teams', () => {
    expect(new DiscordFormatConverter().fromMarkdown(reply)).toBe(
      '> first line\n> second line\n> \n> para two\n\nafter',
    );
    expect(new TeamsFormatConverter().fromMarkdown(reply)).toBe(
      '> first line\n> second line\n>\n> para two\n\nafter',
    );
  });
});
