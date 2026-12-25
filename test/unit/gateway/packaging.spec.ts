import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

import { GATEWAY_PACKAGE_VERSION } from '../../../packages/gateway/src/version.js';

it('reports the package version at run time', () => {
  const pkg = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../../packages/gateway/package.json', import.meta.url)),
      'utf8',
    ),
  ) as { version: string };

  expect(GATEWAY_PACKAGE_VERSION).toBe(pkg.version);
});
