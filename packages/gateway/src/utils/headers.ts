import { GATEWAY_PACKAGE_VERSION } from '../version.js';

/**
 * Headers that are safe and useful to forward to upstream AI providers.
 *
 * Entries are matched case-insensitively. Glob patterns (`*`) match any suffix.
 * Extend this list when providers add new public headers.
 */
export const FORWARD_HEADER_ALLOWLIST: readonly string[] = [
  'openai-beta',

  'anthropic-beta',
  'anthropic-version',
  'anthropic-dangerous-direct-browser-access',

  'x-amzn-bedrock-*',
  'x-amzn-trace-id',
  'x-amzn-requestid',

  'x-ms-client-*',

  'x-goog-*',
  'x-vertex-*',

  'cf-aig-*',

  'helicone-*',

  'x-portkey-*',

  'x-langsmith-*',
  'langsmith-*',

  'x-bt-*',

  'x-request-id',
  'x-correlation-id',
  'x-trace-id',
  'traceparent',
  'tracestate',

  'x-stainless-*',
  'x-retry-*',

  'accept',
  'accept-encoding',
] as const;

function matchesAllowlist(name: string): boolean {
  return FORWARD_HEADER_ALLOWLIST.some((pattern) =>
    pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
  );
}

/** Keeps the headers a provider may see and names the gateway as the user agent. */
export function prepareForwardHeaders(incoming: Headers): Headers {
  const forwarded = new Headers();

  incoming.forEach((value, name) => {
    if (matchesAllowlist(name)) forwarded.set(name, value);
  });

  forwarded.set('user-agent', `@frogbotai/gateway/${GATEWAY_PACKAGE_VERSION}`);

  return forwarded;
}
