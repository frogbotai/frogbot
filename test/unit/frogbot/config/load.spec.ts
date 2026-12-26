import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { loadConfig, resolveConfigDir } from '../../../../packages/frogbot/src/config/load.js';
import { getPlatformPlugin } from '../../../../packages/frogbot/src/config/platformPlugin.js';

const dirs: string[] = [];
const CONFIG = 'export default { collections: [], _internal: {} };\n';

async function makeDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'frogbot-load-config-'));
  dirs.push(dir);

  return dir;
}

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('frogbot loadConfig', () => {
  it('finds a config inside src/', async () => {
    const dir = await makeDir();
    await mkdir(join(dir, 'src'));
    await writeFile(join(dir, 'src', 'frogbot.config.mjs'), CONFIG);

    await expect(loadConfig({ cwd: dir })).resolves.toMatchObject({ collections: [] });
  });

  it('prefers src/ over the project root when both exist', async () => {
    const dir = await makeDir();
    await mkdir(join(dir, 'src'));

    await writeFile(
      join(dir, 'src', 'frogbot.config.mjs'),
      'export default { collections: [1], _internal: {} };\n',
    );

    await writeFile(
      join(dir, 'frogbot.config.mjs'),
      'export default { collections: [2], _internal: {} };\n',
    );

    await expect(loadConfig({ cwd: dir })).resolves.toMatchObject({ collections: [1] });
  });

  it('throws when no config exists up the tree', async () => {
    const dir = await makeDir();

    await expect(loadConfig({ cwd: dir })).rejects.toThrow('could not find frogbot.config');
  });

  it('throws [frogbot] failed to load <path> wrapping the underlying cause on import failure', async () => {
    const dir = await makeDir();
    const path = join(dir, 'src', 'frogbot.config.mjs');

    await mkdir(join(dir, 'src'));
    await writeFile(path, "throw new Error('config-runtime-error');\n");

    await expect(loadConfig({ cwd: dir })).rejects.toMatchObject({
      message: `[frogbot] failed to load ${path}`,
      cause: { message: 'config-runtime-error' },
    });
  });

  describe('FROGBOT_PLATFORM_PLUGIN', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      delete (globalThis as { platformPluginOrder?: string[] }).platformPluginOrder;
    });

    async function makeApp(pluginSource: string): Promise<string> {
      const dir = await makeDir();
      const pkg = join(dir, 'node_modules', 'fixture-platform-plugin');

      await mkdir(pkg, { recursive: true });

      await writeFile(
        join(pkg, 'package.json'),
        JSON.stringify({ name: 'fixture-platform-plugin', type: 'module', exports: './index.js' }),
      );

      await writeFile(join(pkg, 'index.js'), pluginSource);

      await writeFile(
        join(dir, 'frogbot.config.mjs'),
        `(globalThis.platformPluginOrder ??= []).push('config');\n${CONFIG}`,
      );

      return dir;
    }

    it('registers the named package before it imports the config', async () => {
      const dir = await makeApp(
        "(globalThis.platformPluginOrder ??= []).push('plugin');\nexport default (config) => ({ ...config, marker: true });\n",
      );

      vi.stubEnv('FROGBOT_PLATFORM_PLUGIN', 'fixture-platform-plugin');

      await loadConfig({ cwd: dir });

      expect((globalThis as { platformPluginOrder?: string[] }).platformPluginOrder).toEqual([
        'plugin',
        'config',
      ]);
      expect(await getPlatformPlugin()?.({} as never)).toEqual({ marker: true });
    });

    it('fails by name when the package cannot be resolved', async () => {
      const dir = await makeApp('export default (config) => config;\n');
      vi.stubEnv('FROGBOT_PLATFORM_PLUGIN', 'missing-platform-plugin');

      await expect(loadConfig({ cwd: dir })).rejects.toThrow(
        '[frogbot] FROGBOT_PLATFORM_PLUGIN=missing-platform-plugin could not be loaded',
      );
    });

    it('fails by name when the default export is not a plugin', async () => {
      const dir = await makeApp('export const dojo = () => (config) => config;\n');
      vi.stubEnv('FROGBOT_PLATFORM_PLUGIN', 'fixture-platform-plugin');

      await expect(loadConfig({ cwd: dir })).rejects.toThrow(
        '[frogbot] FROGBOT_PLATFORM_PLUGIN=fixture-platform-plugin could not be loaded: its default export is not a plugin',
      );
    });
  });
});

describe('frogbot resolveConfigDir', () => {
  it('returns the directory holding the config', async () => {
    const dir = await makeDir();
    await writeFile(join(dir, 'frogbot.config.mjs'), CONFIG);

    expect(resolveConfigDir(dir)).toBe(dir);
  });

  it('returns src/ when the config lives there', async () => {
    const dir = await makeDir();
    await mkdir(join(dir, 'src'));
    await writeFile(join(dir, 'src', 'frogbot.config.mjs'), CONFIG);

    expect(resolveConfigDir(dir)).toBe(join(dir, 'src'));
  });

  it('returns null when no config exists up the tree', async () => {
    const dir = await makeDir();

    expect(resolveConfigDir(dir)).toBeNull();
  });

  it('honors FROGBOT_CONFIG_PATH', async () => {
    const dir = await makeDir();
    await mkdir(join(dir, 'suite'));
    await writeFile(join(dir, 'suite', 'config.ts'), CONFIG);
    process.env.FROGBOT_CONFIG_PATH = join(dir, 'suite', 'config.ts');

    onTestFinished(() => {
      delete process.env.FROGBOT_CONFIG_PATH;
    });

    expect(resolveConfigDir(process.cwd())).toBe(join(dir, 'suite'));
  });

  it('returns null when FROGBOT_CONFIG_PATH points at a missing file', async () => {
    const dir = await makeDir();
    process.env.FROGBOT_CONFIG_PATH = join(dir, 'missing.ts');

    onTestFinished(() => {
      delete process.env.FROGBOT_CONFIG_PATH;
    });

    expect(resolveConfigDir(process.cwd())).toBeNull();
  });
});
