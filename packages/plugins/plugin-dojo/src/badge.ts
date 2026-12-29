import type { FrogBotConfig } from 'frogbot';

const BADGE = '@frogbotai/plugin-dojo/client#DojoBadge';

const SIGN_IN_BUTTONS = '@frogbotai/ui/admin/rsc#SignInButtons';

/**
 * Puts the badge and the sign-in buttons in the import map, with or without `DOJO=1`. Dojo generates
 * the import map at build time, when `DOJO=1` isn't set, and a component missing from the import map
 * renders nothing (a provider, its children too), so both must be there before `DOJO=1` adds them.
 */
export function withDojoImports(config: FrogBotConfig): FrogBotConfig {
  return {
    ...config,
    admin: {
      ...config.admin,
      dependencies: {
        ...config.admin?.dependencies,
        [BADGE]: { path: BADGE, type: 'component' },
        [SIGN_IN_BUTTONS]: { path: SIGN_IN_BUTTONS, type: 'component' },
      },
    },
  };
}

/**
 * Adds the "Made with FrogBot" badge to every admin page, after the app's own providers. Adds it
 * once, even when `dojo()` runs twice.
 */
export function withDojoBadge(config: FrogBotConfig): FrogBotConfig {
  const providers = config.admin?.components?.providers ?? [];

  if (providers.includes(BADGE)) return config;

  return {
    ...config,
    admin: {
      ...config.admin,
      components: { ...config.admin?.components, providers: [...providers, BADGE] },
    },
  };
}
