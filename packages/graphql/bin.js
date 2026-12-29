#!/usr/bin/env node
const nodeModule = await import('node:module');
if (typeof nodeModule.default.registerHooks === 'function') {
  nodeModule.default.registerHooks = undefined;
}

const { tsImport } = await import('tsx/esm/api');

try {
  const { bin } = await tsImport('./dist/bin/index.js', import.meta.url);
  await bin();
} catch (err) {
  console.error('[frogbot] error:', err);
  process.exit(1);
}
