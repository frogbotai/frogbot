import type { SanitizedConfig } from 'payload';
import { genImportMapIterateFields } from 'payload';
import { isUserMenuSettingsGroup } from 'payload/shared';

import { isIconComponent } from '../../admin/icons.js';
import { isNavLink } from '../../admin/navItems.js';
import type { BuiltChatComponents, RootAdminComponents, SettingsEntry } from '../../admin/types.js';
import { signInMethods } from '../../config/rewriteComponentPaths.js';
import type { AddToImportMap, Imports, InternalImportMap } from './index.js';
import { iterateCollections } from './iterateCollections.js';
import { iterateGlobals } from './iterateGlobals.js';

export function iterateConfig({
  addToImportMap,
  baseDir,
  config,
  importMap,
  imports,
}: {
  addToImportMap: AddToImportMap;
  baseDir: string;
  config: SanitizedConfig;
  importMap: InternalImportMap;
  imports: Imports;
}) {
  iterateCollections({
    addToImportMap,
    baseDir,
    collections: config.collections,
    config,
    importMap,
    imports,
  });

  for (const collection of config.collections) {
    for (const { icon } of signInMethods(collection)) {
      if (icon && isIconComponent(icon)) addToImportMap(icon);
    }
  }

  iterateGlobals({
    addToImportMap,
    baseDir,
    config,
    globals: config.globals,
    importMap,
    imports,
  });

  if (config?.blocks) {
    const blocks = Object.values(config.blocks);
    if (blocks?.length) {
      genImportMapIterateFields({
        addToImportMap,
        baseDir,
        config,
        fields: blocks,
        importMap,
        imports,
      });
    }
  }

  if (typeof config.admin?.avatar === 'object') {
    addToImportMap(config.admin?.avatar?.Component);
  }

  addToImportMap(config.admin?.components?.Nav);
  addToImportMap(config.admin?.components?.header);
  addToImportMap(config.admin?.components?.logout?.Button);
  addToImportMap(config.admin?.components?.settingsMenu);

  for (const item of config.admin?.components?.userMenuSettingsItems ?? []) {
    if (isUserMenuSettingsGroup(item)) {
      for (const groupedItem of item.items) addToImportMap(groupedItem);
    } else {
      addToImportMap(item);
    }
  }

  addToImportMap(config.admin?.components?.graphics?.Icon);
  addToImportMap(config.admin?.components?.graphics?.Logo);

  const shellComponents = config.admin?.components as typeof config.admin.components &
    RootAdminComponents;

  addToImportMap(shellComponents.afterAccountMenu);
  addToImportMap(shellComponents.beforeAccountMenu);
  addToImportMap(shellComponents.afterBottomRail);
  addToImportMap(shellComponents.beforeBottomRail);
  addToImportMap(shellComponents.beforeSidebarClose);

  if (Array.isArray(shellComponents.navItems)) {
    for (const item of shellComponents.navItems) {
      if (!isNavLink(item)) addToImportMap(item);
      else if (isIconComponent(item.icon)) addToImportMap(item.icon);
    }
  }

  addToImportMap(shellComponents.navSections);

  const chatComponents: BuiltChatComponents | undefined = shellComponents.chat;

  addToImportMap(chatComponents?.Chat);
  addToImportMap(chatComponents?.Greeting);
  addToImportMap(chatComponents?.UserMessageActions);
  addToImportMap(chatComponents?.AssistantMessageActions);
  addToImportMap(chatComponents?.ChatTitle);
  addToImportMap(chatComponents?.AgentPicker);
  addToImportMap(chatComponents?.AddMenu);
  addToImportMap(chatComponents?.composerMenuItems);
  addToImportMap(chatComponents?.afterAddMenu);
  addToImportMap(chatComponents?.beforeModelPicker);
  addToImportMap(chatComponents?.ModelPicker);
  addToImportMap(chatComponents?.MicButton);
  addToImportMap(chatComponents?.SendButton);

  for (const viewer of chatComponents?.fileViewers ?? []) addToImportMap(viewer.Component);

  for (const kind of Object.values(chatComponents?.artifactKinds ?? {})) {
    addToImportMap(kind.Component);
  }

  for (const components of Object.values(chatComponents?.toolComponents ?? {})) {
    for (const component of Object.values(components)) addToImportMap(component);
  }

  const settings = (
    config.admin as typeof config.admin & {
      settings?: SettingsEntry[];
    }
  ).settings;

  for (const entry of settings ?? []) {
    addToImportMap(entry.Component);

    if (isIconComponent(entry.icon)) addToImportMap(entry.icon);
  }

  addToImportMap(config.admin?.components?.actions);
  addToImportMap(config.admin?.components?.afterDashboard);
  addToImportMap(config.admin?.components?.afterLogin);
  addToImportMap(config.admin?.components?.afterNav);
  addToImportMap(config.admin?.components?.afterNavLinks);
  addToImportMap(config.admin?.components?.beforeDashboard);
  addToImportMap(config.admin?.components?.beforeLogin);
  addToImportMap(config.admin?.components?.beforeNav);
  addToImportMap(config.admin?.components?.beforeNavLinks);

  addToImportMap(config.admin?.components?.providers);

  for (const tab of config.admin?.components?.sidebar?.tabs ?? []) {
    addToImportMap(tab.components.Icon);
    addToImportMap(tab.components.Content);
  }

  if (config.admin?.components?.views) {
    if (Object.keys(config.admin?.components?.views)?.length) {
      for (const key in config.admin?.components?.views) {
        const adminViewConfig = config.admin?.components?.views[key];
        addToImportMap(adminViewConfig?.Component);
      }
    }
  }

  if (config.admin?.dashboard?.widgets?.length) {
    for (const dashboardWidget of config.admin.dashboard.widgets) {
      addToImportMap(dashboardWidget.Component);
      if (dashboardWidget.fields?.length) {
        genImportMapIterateFields({
          addToImportMap,
          baseDir,
          config,
          fields: dashboardWidget.fields,
          importMap,
          imports,
        });
      }
    }
  }

  if (config?.admin?.importMap?.generators?.length) {
    for (const generator of config.admin.importMap.generators) {
      generator({
        addToImportMap,
        baseDir,
        config,
        importMap,
        imports,
      });
    }
  }

  if (config?.admin?.dependencies) {
    for (const dependency of Object.values(config.admin.dependencies)) {
      addToImportMap(dependency.path);
    }
  }
}
