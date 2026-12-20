import { describe, expect, it } from 'vitest';

import { waitsInComposer } from '../../../../packages/ui/src/chat/waiting-decisions';

describe('waitsInComposer', () => {
  it('matches an exact tool name', () => {
    expect(waitsInComposer('question', ['question'])).toBe(true);
    expect(waitsInComposer('question_extra', ['question'])).toBe(false);
  });

  it('matches every tool of an MCP server from its `<server>_*` entry', () => {
    expect(waitsInComposer('github_create_issue', ['github_*'])).toBe(true);
    expect(waitsInComposer('gitlab_create_issue', ['github_*'])).toBe(false);
  });

  it('keeps a call in the thread when the agent lists no composer tools', () => {
    expect(waitsInComposer('question', undefined)).toBe(false);
    expect(waitsInComposer('question', [])).toBe(false);
  });
});
