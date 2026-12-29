import { RenderServerComponent } from '@payloadcms/ui/elements/RenderServerComponent';
import type { RootAdminComponents } from 'frogbot';
import { attachRegisteredFrogBot, isNavLink } from 'frogbot/internal';
import type { CustomComponent, NavPreferences, PayloadRequest, ServerProps } from 'payload';
import { formatAdminURL, PREFERENCE_KEYS } from 'payload/shared';
import { Fragment, type ReactNode } from 'react';

import FolderIcon from '../../../icons/icons/FolderIcon.js';
import SettingIcon from '../../../icons/icons/SettingIcon.js';
import TileIcon from '../../../icons/icons/TileIcon.js';
import { NAV_SECTION_PREFERENCE_PREFIX } from '../../../nav/navSectionPreference.js';
import {
  getSettingsCollections,
  getSettingsEntries,
  resolveSettingsSection,
  usesFrogBotSettings,
} from '../../views/Settings/resolveSection.js';
import { buildPaletteModel } from '../CommandPalette/buildPaletteModel.js';
import { buildSettingsNav } from '../SettingsNav/buildSettingsNav.js';
import { buildNavModel, type NavConfigItem } from './buildNavModel.js';
import { FrogBotNavClient, FrogBotSettingsNavClient } from './index.client.js';
import { renderNavIcon } from './renderNavIcon.js';
import { resolveNavItems } from './resolveNavItems.js';

type SavedNavPreferences = {
  nav: (NavPreferences & { width?: number | null }) | null;
  sections: Record<string, unknown>;
};

async function getNavPreferences(req?: PayloadRequest): Promise<SavedNavPreferences> {
  const saved: SavedNavPreferences = { nav: null, sections: {} };

  if (!req?.user?.collection) return saved;

  const result = await req.payload.find({
    collection: 'payload-preferences',
    depth: 0,
    overrideAccess: true,
    pagination: false,
    req,
    where: {
      and: [
        {
          or: [
            { key: { equals: PREFERENCE_KEYS.NAV } },
            { key: { like: NAV_SECTION_PREFERENCE_PREFIX } },
          ],
        },
        { 'user.relationTo': { equals: req.user.collection } },
        { 'user.value': { equals: req.user.id } },
      ],
    },
  });

  for (const { key, value } of result.docs) {
    if (key === PREFERENCE_KEYS.NAV) saved.nav = value as SavedNavPreferences['nav'];
    else if (typeof key === 'string' && key.startsWith(NAV_SECTION_PREFERENCE_PREFIX)) {
      saved.sections[key] = value;
    }
  }

  return saved;
}

function getAccount({ payload, user }: Pick<FrogBotNavProps, 'payload' | 'user'>): {
  accountEmail?: string;
  accountName?: string;
} {
  const accountUser = user as (Record<string, unknown> & { collection?: string }) | undefined;
  const titleField = accountUser?.collection
    ? payload?.collections?.[accountUser.collection]?.config.admin?.useAsTitle
    : undefined;

  const title = titleField && titleField !== 'id' ? accountUser?.[titleField] : accountUser?.name;

  return {
    accountEmail: typeof accountUser?.email === 'string' ? accountUser.email : undefined,
    accountName: (typeof title === 'string' && title.trim()) || undefined,
  };
}

export type FrogBotNavProps = {
  collectionSlug?: string;
  CustomAvatar?: ReactNode;
  docID?: number | string;
  req?: PayloadRequest;
} & ServerProps;

/** Whether the page belongs in FrogBot's Settings: a `/settings` page, Account, or a Settings collection. */
export function isSettingsPage({
  collectionSlug,
  config,
  params,
  viewType,
}: Pick<FrogBotNavProps, 'collectionSlug' | 'params' | 'viewType'> & {
  config: NonNullable<FrogBotNavProps['payload']>['config'];
}): boolean {
  if (!usesFrogBotSettings(config)) return false;

  const segments = params?.segments;
  const first = Array.isArray(segments) ? segments[0] : segments;

  return (
    first === 'settings' ||
    viewType === 'account' ||
    getSettingsCollections(config).some(({ slug }) => slug === collectionSlug)
  );
}

export async function FrogBotNav(props: FrogBotNavProps) {
  const {
    collectionSlug,
    CustomAvatar,
    docID,
    documentSubViewType,
    i18n,
    locale,
    params,
    payload,
    permissions,
    req,
    searchParams,
    user,
    viewType,
    visibleEntities,
  } = props;

  if (!payload?.config || !permissions || !visibleEntities) return null;

  const frogbotReq = req ? attachRegisteredFrogBot(req) : undefined;
  const chatDetail = frogbotReq?.frogbot.config.chat.enabled === true;

  const { admin, routes } = payload.config;
  const shellComponents = admin.components as typeof admin.components & RootAdminComponents;
  const navItems = await resolveNavItems({
    collectionSlug,
    config: payload.config,
    docID,
    importMap: payload.importMap,
    params,
    req: frogbotReq,
    viewType,
  });

  const navLinks = navItems.filter(isNavLink) as NavConfigItem[];
  const modelProps = {
    config: payload.config,
    i18n,
    navItems: navLinks,
    permissions,
    visibleEntities,
  };

  const settingsEntries =
    frogbotReq && usesFrogBotSettings(payload.config)
      ? (
          await resolveSettingsSection({
            entries: getSettingsEntries(payload.config),
            req: frogbotReq,
            routePath: '',
          })
        ).accessible
      : [];

  const paletteModel = buildPaletteModel({ ...modelProps, settingsEntries });

  const serverProps = {
    collectionSlug,
    docID,
    i18n,
    locale,
    params,
    payload,
    permissions,
    req,
    searchParams,
    user,
    visibleEntities,
  };

  const configBySlug = new Map(payload.config.collections.map((entry) => [entry.slug, entry]));
  const palette = {
    ...paletteModel,
    collections: paletteModel.collections.map((entry) =>
      entry.thumbnail
        ? {
            ...entry,
            thumbnail: {
              ...entry.thumbnail,
              icon: renderNavIcon({
                icon: (
                  configBySlug.get(entry.slug)?.admin as
                    { icon?: CustomComponent | string } | undefined
                )?.icon,
                importMap: payload.importMap,
                serverProps,
                size: 18,
              }),
            },
          }
        : entry,
    ),
  };

  const clientProps = { documentSubViewType, viewType };
  const render = (
    Component: Parameters<typeof RenderServerComponent>[0]['Component'],
    key?: string,
  ) =>
    RenderServerComponent({
      Component,
      clientProps,
      importMap: payload.importMap,
      key,
      serverProps,
    });

  const renderMany = (
    components: Parameters<typeof RenderServerComponent>[0]['Component'][] | undefined,
    key: string,
  ) => components?.map((component, index) => render(component, `${key}-${index}`));

  const settingsMenu = Array.isArray(admin.components.settingsMenu)
    ? admin.components.settingsMenu.map((component, index) =>
        render(component, `settings-${index}`),
      )
    : [];

  const account = getAccount({ payload, user });
  const accountMenu = {
    afterAccountMenu: (
      <>
        {renderMany(shellComponents.afterAccountMenu, 'after-account-menu')}
        {settingsMenu}
      </>
    ),
    beforeAccountMenu: renderMany(shellComponents.beforeAccountMenu, 'before-account-menu'),
    logout: admin.components.logout?.Button ? render(admin.components.logout.Button) : undefined,
    logoutPath: formatAdminURL({ adminRoute: routes.admin, path: admin.routes.logout }),
  };

  if (frogbotReq && isSettingsPage({ collectionSlug, config: payload.config, params, viewType })) {
    const navPreferences = await getNavPreferences(req);
    const settings = await buildSettingsNav({
      config: payload.config,
      permissions,
      req: frogbotReq,
      visibleEntities,
    });

    const fallbackIcons = {
      collection: <FolderIcon size={20} />,
      collections: <TileIcon size={20} />,
      entry: <SettingIcon size={20} />,
    };

    return (
      <FrogBotSettingsNavClient
        {...accountMenu}
        {...account}
        chatDetail={chatDetail}
        accountHref={settings.accountHref}
        backHref={settings.backHref}
        initialOpen={navPreferences.nav?.open}
        initialWidth={navPreferences.nav?.width ?? undefined}
        items={settings.items.map(({ href, icon, kind, label }) => ({
          href,
          icon:
            renderNavIcon({ icon, importMap: payload.importMap, serverProps, size: 20 }) ??
            fallbackIcons[kind],
          label,
        }))}
        palette={palette}
      />
    );
  }

  const navModel = buildNavModel(modelProps);
  const navPreferences = await getNavPreferences(req);

  const withIcon = (item: NavConfigItem) => ({
    ...item,
    icon: renderNavIcon({
      className: 'fb-app-sidebar__icon',
      icon: item.icon,
      importMap: payload.importMap,
      serverProps,
      size: 24,
    }),
  });

  const configuredItems = [
    ...navItems.map((item, index) =>
      isNavLink(item) ? (
        withIcon(item)
      ) : (
        <Fragment key={`nav-item-${index}`}>{render(item, `nav-item-${index}`)}</Fragment>
      ),
    ),
    ...navModel.topLevelItems.map(withIcon),
  ];

  const beforeNavLinks = admin.components.beforeNavLinks?.map((component, index) =>
    render(component, `before-nav-${index}`),
  );

  const afterNavLinks = admin.components.afterNavLinks?.map((component, index) =>
    render(component, `after-nav-${index}`),
  );

  const beforeNav = renderMany(admin.components.beforeNav, 'before-nav-slot');
  const afterNav = renderMany(admin.components.afterNav, 'after-nav-slot');

  const logo = render(admin.components.graphics?.Icon);
  const homePath = formatAdminURL({ adminRoute: routes.admin, path: '' });

  return (
    <FrogBotNavClient
      {...accountMenu}
      chatDetail={chatDetail}
      CustomAvatar={CustomAvatar}
      {...account}
      accountPath={formatAdminURL({ adminRoute: routes.admin, path: admin.routes.account })}
      afterBottomRail={renderMany(shellComponents.afterBottomRail, 'after-bottom-rail')}
      afterNav={afterNav?.length ? afterNav : undefined}
      afterNavLinks={afterNavLinks}
      beforeBottomRail={renderMany(shellComponents.beforeBottomRail, 'before-bottom-rail')}
      beforeNav={beforeNav?.length ? beforeNav : undefined}
      beforeNavLinks={beforeNavLinks}
      beforeSidebarClose={renderMany(shellComponents.beforeSidebarClose, 'before-sidebar-close')}
      homePath={homePath}
      initialOpen={navPreferences.nav?.open}
      initialWidth={navPreferences.nav?.width ?? undefined}
      initialPreferences={navPreferences.sections}
      items={configuredItems}
      logo={logo}
      palette={palette}
      sections={renderMany(shellComponents.navSections, 'nav-section')}
      settingsPath={formatAdminURL({ adminRoute: routes.admin, path: '/settings' })}
    />
  );
}
