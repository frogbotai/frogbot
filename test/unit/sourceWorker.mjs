import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { isMainThread } from 'node:worker_threads';

if (!isMainThread) {
  const require = createRequire(new URL('../../packages/frogbot/package.json', import.meta.url));

  await import(pathToFileURL(require.resolve('tsx')).href);
}
