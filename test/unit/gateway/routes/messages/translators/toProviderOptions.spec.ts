import { describe, expect, it } from 'vitest';

import { parseMessagesRequest } from '../../../../../../packages/gateway/src/routes/messages/schema.js';
import { toProviderOptions } from '../../../../../../packages/gateway/src/routes/messages/translators/index.js';

function optionsFor(fields: Record<string, unknown>) {
  return toProviderOptions(
    parseMessagesRequest({
      model: 'anthropic/claude-sonnet-5-5',
      max_tokens: 128,
      messages: [{ role: 'user', content: 'hi' }],
      ...fields,
    }),
  );
}

describe('toProviderOptions', () => {
  it('returns no namespaces for a plain request', () => {
    expect(optionsFor({ thinking: null, mcp_servers: [], container: null })).toEqual({});
  });

  it('puts cross-provider settings under unknown', () => {
    expect(
      optionsFor({
        output_config: { effort: 'high' },
        service_tier: 'auto',
        cache_control: { type: 'ephemeral' },
        models: ['acme/backup'],
      }),
    ).toEqual({
      unknown: {
        reasoning_effort: 'high',
        service_tier: 'auto',
        cache_control: { type: 'ephemeral' },
        models: ['acme/backup'],
      },
    });
  });

  it('keeps a passthrough reasoning_effort unless output_config sets one', () => {
    expect(optionsFor({ reasoning_effort: 'low' })).toEqual({
      unknown: { reasoning_effort: 'low' },
    });
    expect(optionsFor({ reasoning_effort: 'low', output_config: { effort: 'max' } })).toEqual({
      unknown: { reasoning_effort: 'max' },
    });
  });

  it('maps thinking, parallel tool use and MCP servers to Anthropic options', () => {
    expect(
      optionsFor({
        thinking: { type: 'enabled', budget_tokens: 2048, display: 'omitted' },
        tool_choice: { type: 'auto', disable_parallel_tool_use: true },
        mcp_servers: [
          {
            type: 'url',
            name: 'docs',
            url: 'https://mcp.example.com',
            authorization_token: 'token',
            tool_configuration: { enabled: true, allowed_tools: ['search'] },
          },
        ],
      }),
    ).toEqual({
      anthropic: {
        thinking: { type: 'enabled', budgetTokens: 2048, display: 'omitted' },
        disableParallelToolUse: true,
        mcpServers: [
          {
            type: 'url',
            name: 'docs',
            url: 'https://mcp.example.com',
            authorizationToken: 'token',
            toolConfiguration: { enabled: true, allowedTools: ['search'] },
          },
        ],
      },
    });
  });

  it.each([
    ['an id', 'container_1', { id: 'container_1' }],
    [
      'skills, with a provider reference for custom ones',
      {
        skills: [
          { type: 'anthropic', skill_id: 'pptx', version: 'latest' },
          { type: 'custom', skill_id: 'skill_1' },
        ],
      },
      {
        skills: [
          { type: 'anthropic', skillId: 'pptx', version: 'latest' },
          { type: 'custom', providerReference: { anthropic: 'skill_1' } },
        ],
      },
    ],
  ])('maps a container given as %s', (_name, container, expected) => {
    expect(optionsFor({ container })).toEqual({ anthropic: { container: expected } });
  });

  it("passes Vercel's gateway options through", () => {
    expect(optionsFor({ providerOptions: { gateway: { only: ['bedrock'] } } })).toEqual({
      gateway: { only: ['bedrock'] },
    });
  });
});
