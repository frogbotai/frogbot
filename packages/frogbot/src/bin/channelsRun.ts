import type { Payload } from 'payload';

import { getChannelHost } from '../channels/host.js';
import { loadConfig } from '../config/load.js';
import type { FrogBot } from '../frogbot.js';
import { formatCliError } from './formatCliError.js';

export async function channelsRun(): Promise<void> {
  let payload: Payload | undefined;
  let frogbot: FrogBot | undefined;
  const controller = new AbortController();
  let exitCode = 0;

  const stop = () => controller.abort();

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    const config = await loadConfig({ cwd: process.cwd() });
    const payloadConfig = await config._internal.payloadConfig;
    const [{ BasePayload }, { initFrogBotFromPayload }] = await Promise.all([
      import('payload'),
      import('../frogbot.js'),
    ]);

    const runtime = new BasePayload();

    payload = runtime;

    await runtime.init({ config: payloadConfig, cron: false, disableOnInit: true });

    frogbot = await initFrogBotFromPayload(runtime, config, {
      runPayloadOnInit: true,
      startChannelGateway: false,
    });

    const host = getChannelHost(frogbot);

    if (!host?.gateway.hasAdapters()) {
      console.log('[frogbot] channels:run: no gateway channel adapters configured.');
    } else {
      await host.gateway.run(controller.signal);
    }
  } catch (error) {
    exitCode = 1;

    console.error(formatCliError(error, 'channels:run failed'));
  } finally {
    try {
      if (frogbot) await frogbot.destroy();
      else await payload?.destroy();
    } catch (error) {
      exitCode = 1;

      console.error(formatCliError(error, 'channels:run failed'));
    }

    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }

  process.exit(exitCode);
}
