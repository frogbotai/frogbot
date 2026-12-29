import { describe, expect, it } from 'vitest';

import { startupBanner } from '../../../../packages/gateway/src/cli/banner.js';
import { providerMap } from '../config/fixtures.js';

describe('startupBanner', () => {
  it('summarizes startup state under 20 lines', () => {
    const banner = startupBanner({
      config: {
        providers: providerMap({ openai: { apiKey: 'test' } }),
        hooks: { beforeUpstream: [() => {}], afterOperation: [() => {}] },
        logger: { level: 'debug' },
        tracing: { endpoint: 'http://otel.test/v1/traces' },
      },
      host: '0.0.0.0',
      port: 3939,
      sources: [{ kind: 'defaults' }, { kind: 'env', path: '/tmp/gateway.config.ts' }],
    });

    expect(banner.split('\n').length).toBeLessThan(20);
    expect(banner).toContain('listen: http://localhost:3939');
    expect(banner).toContain('providers: openai\n');
    expect(banner).not.toContain('modalities:');
    expect(banner).toContain('hooks: beforeUpstream:1, afterOperation:1');
    expect(banner).toContain('config sources: defaults, env=/tmp/gateway.config.ts');
  });
});
