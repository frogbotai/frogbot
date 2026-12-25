import type { AuthStrategy, AuthStrategyFunctionArgs, AuthStrategyResult } from './types.js';

export async function executeAuthStrategy({
  collection,
  strategy,
  ...args
}: {
  collection: string;
  strategy: AuthStrategy;
} & AuthStrategyFunctionArgs): Promise<AuthStrategyResult> {
  try {
    return await strategy.authenticate(args);
  } catch (err) {
    args.frogbot.logger.error(
      { err },
      `[frogbot] auth strategy '${strategy.name}' on '${collection}' failed`,
    );

    throw err;
  }
}
