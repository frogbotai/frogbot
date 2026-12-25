import type { Config as PayloadConfig } from 'payload';

import {
  AGENTS_VIEW,
  CREATE_FIRST_USER_VIEW,
  fillViewMeta,
  SETTINGS_VIEW,
  wrapDashboard,
} from '../admin/config/sanitize.js';
import { defaultNavItems, defaultNavSections } from '../admin/navItems.js';
import type { FrogBotComponent, RootAdminMetaConfig } from '../admin/types.js';
import { collectArtifactKinds } from '../artifacts/sanitize.js';
import { resolveUserSlug } from '../auth/resolveUserSlug.js';
import type { AnyTool } from '../tools/types.js';
import { resolveSourceDir } from './sourceDir.js';
import type { FrogBotConfig } from './types.js';
import { type AttachFrogBot, wrapLivePreview } from './wrapRequest.js';

/** The admin panel's config, with FrogBot's views, sidebar, branding and chat components filled in. */
export function buildAdminConfig({
  config,
  chatEnabled,
  attachFrogBot,
}: {
  config: FrogBotConfig;
  /** Chat is on, so agents get their admin pages. */
  chatEnabled: boolean;
  attachFrogBot: AttachFrogBot;
}): PayloadConfig['admin'] {
  const { admin } = config;
  const { autoLogin = false, dashboard, livePreview, weekStartsOn, ...adminRest } = admin ?? {};

  const hasAdminSignIn = config.collections.some(
    ({ slug, auth }) =>
      typeof auth === 'object' && auth.signIn?.length && slug === resolveUserSlug(config),
  );

  const hasViewActions = config.collections.some((collection) =>
    collection.admin?.views?.slice(1).some((view) => view.components?.actions?.length),
  );

  const toolComponents: Record<string, Record<string, FrogBotComponent>> = {};
  const toolPanels: Record<string, Record<string, NonNullable<AnyTool['panel']>>> = {};

  for (const agent of config.agents ?? []) {
    for (const tool of agent.tools ?? []) {
      if (!('component' in tool) || tool.component === undefined) continue;

      (toolComponents[agent.slug] ??= {})[tool.slug] = tool.component;

      if (tool.panel) (toolPanels[agent.slug] ??= {})[tool.slug] = tool.panel;
    }
  }

  const artifactKinds = Object.fromEntries(
    collectArtifactKinds(config.agents).map(({ slug, label, icon, component }) => [
      slug,
      { Component: component, label, ...(icon ? { icon } : {}) },
    ]),
  );

  const chatAdditions = {
    ...(Object.keys(toolComponents).length > 0 ? { toolComponents } : {}),
    ...(Object.keys(toolPanels).length > 0 ? { toolPanels } : {}),
    ...(Object.keys(artifactKinds).length > 0 ? { artifactKinds } : {}),
  };

  const adminMeta: RootAdminMetaConfig = {
    defaultOGImageType: 'static',
    titleSuffix: '- FrogBot',
    ...admin?.meta,
    openGraph: {
      description:
        'FrogBot is an open-source AI agent framework you configure in one TypeScript file, then deploy anywhere or run as a Docker image.',
      siteName: 'FrogBot',
      ...admin?.meta?.openGraph,
    },
  };

  return {
    ...adminRest,
    autoLogin: false,
    avatar: adminRest.avatar ?? 'default',
    ...(livePreview ? { livePreview: wrapLivePreview(livePreview, attachFrogBot) } : {}),
    ...(dashboard ? { dashboard: wrapDashboard(dashboard, attachFrogBot) } : {}),
    components: {
      ...admin?.components,
      ...(hasViewActions
        ? {
            actions: [
              ...(admin?.components?.actions ?? []),
              '@frogbotai/ui/admin/rsc#CollectionViewActions',
            ],
          }
        : {}),
      ...(autoLogin !== false
        ? {
            beforeLogin: [
              '@frogbotai/ui/admin/rsc#LocalSignIn',
              ...(admin?.components?.beforeLogin ?? []),
            ],
          }
        : {}),
      ...(hasAdminSignIn
        ? {
            afterLogin: [
              ...(admin?.components?.afterLogin ?? []),
              '@frogbotai/ui/admin/rsc#SignInButtons',
            ],
          }
        : {}),
      ...(admin?.components?.chat || Object.keys(chatAdditions).length > 0
        ? { chat: { ...admin?.components?.chat, ...chatAdditions } }
        : {}),
      Nav: admin?.components?.Nav ?? '@frogbotai/ui/admin/rsc#FrogBotNav',
      ...{
        navItems: admin?.components?.navItems ?? [...defaultNavItems],
        navSections: admin?.components?.navSections ?? [...defaultNavSections],
      },
      providers: [
        '@frogbotai/ui/admin/rsc#ViewerTimeProvider',
        ...(admin?.components?.providers ?? []),
        '@frogbotai/ui/admin#StepNavReset',
      ],
      graphics: {
        Icon: '@frogbotai/ui/admin/rsc#FrogBotIcon',
        Logo: '@frogbotai/ui/admin/rsc#FrogBotLogo',
        ...admin?.components?.graphics,
      },
      views: Object.fromEntries(
        Object.entries({
          ...admin?.components?.views,
          ...(hasAdminSignIn
            ? {
                createFirstUser:
                  admin?.components?.views?.createFirstUser ?? CREATE_FIRST_USER_VIEW,
              }
            : {}),
          settings: admin?.components?.views?.settings ?? SETTINGS_VIEW,
          ...(chatEnabled ? { agents: admin?.components?.views?.agents ?? AGENTS_VIEW } : {}),
        }).map(([key, view]) => [
          key,
          key === 'account' ||
          key === 'dashboard' ||
          view === CREATE_FIRST_USER_VIEW ||
          typeof view !== 'object' ||
          view === null ||
          Array.isArray(view)
            ? view
            : fillViewMeta(view, adminMeta),
        ]),
      ),
    },
    meta: adminMeta,
    custom: {
      frogbot: { dateFormatSet: admin?.dateFormat !== undefined, weekStartsOn },
    },
    importMap: {
      baseDir: resolveSourceDir(process.cwd()),
      ...admin?.importMap,
      autoGenerate: false,
    },
    ...{ settings: config.settings },
  };
}
