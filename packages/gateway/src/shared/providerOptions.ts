import type { JSONValue } from 'ai';

import { providerOptionsNamespace } from '../utils/params.js';

/** One provider's options under the namespace its SDK reads, without the empty ones. */
export function createProviderOptions(args: {
  providerName: string;
  options: Record<string, JSONValue | undefined>;
}): Record<string, Record<string, JSONValue>> {
  const options = Object.entries(args.options).filter(
    (option): option is [string, JSONValue] => option[1] != null,
  );

  if (options.length === 0) return {};

  return { [providerOptionsNamespace(args.providerName)]: Object.fromEntries(options) };
}
