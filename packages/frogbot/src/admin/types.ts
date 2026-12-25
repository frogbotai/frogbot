import type { Metadata } from 'next';
import type { CustomComponent, Params, ViewTypes } from 'payload';

import type { Access } from '../collections/config/types.js';
import type { RootLivePreviewConfig } from '../config/types.js';
import type { PayloadConfig } from '../types/payload.js';
import type { FrogBotRequest } from '../types/request.js';
import type { IconName } from './icons.js';
import type { DashboardConfig } from './widgets.js';

/** Metadata for the root admin block: Payload's `MetaConfig`, `{ defaultOGImageType?, titleSuffix? }`,
 *  FrogBot's `appIcon` and `Metadata` from `next`. */
export type RootAdminMetaConfig = {
  /** URL path of a square PNG, at least 512 px, in the app's `public/` folder, such as
   *  `'/app-icon.png'`. FrogBot draws the tab and home-screen icons from it. Unset means the
   *  FrogBot frog. */
  appIcon?: string;
  defaultOGImageType?: 'dynamic' | 'static' | 'off';
  titleSuffix?: string;
} & Metadata;

export interface RootAdminGraphics {
  /** Replace the icon in the admin navigation. Defaults to the FrogBot head mark. */
  Icon?: FrogBotComponent;
  /** Replace the logo on the login page. Defaults to the FrogBot wordmark. */
  Logo?: FrogBotComponent;
}

/** A link in the sidebar's top items. */
export interface NavLink {
  /** Icon shown next to the label in the sidebar. */
  icon?: AdminIcon;
  /** Text shown in the sidebar. */
  label: string;
  /** Full path the link navigates to, e.g. `/admin/operations`. */
  path: string;
}

/**
 * One of the sidebar's top items: a link, or a component such as
 * `'@frogbotai/ui/admin#SearchNavItem'`. A component object has no `label`, which tells the two apart.
 */
export type NavItem = NavLink | FrogBotComponent;

/** What a `navItems` function receives: the request and the page being rendered. */
export interface NavItemsArgs {
  /** The collection of the page, when it belongs to one. */
  collectionSlug?: string;
  /** The document being viewed or edited, when there is one. */
  docID?: number | string;
  /** The route params of the admin page, such as `segments`. */
  params?: Params;
  /** The request, with `req.frogbot` attached. */
  req?: FrogBotRequest;
  /** The kind of admin view, such as `document` or `list`. */
  viewType?: ViewTypes;
}

/**
 * Builds the sidebar's top items for the page being rendered. Runs on every admin page render, so
 * keep it fast. Components and icons it returns must already be in the import map.
 */
export type NavItemsFunction = (args: NavItemsArgs) => NavItem[] | Promise<NavItem[]>;

export interface RootAdminComponents {
  /** Add components to the top right of the admin panel. */
  actions?: FrogBotComponent[];
  /** Add items to the account menu, below Settings. */
  afterAccountMenu?: FrogBotComponent[];
  /** Add components after the login form's email and password fields. */
  afterLogin?: FrogBotComponent[];
  /** Add items to the account menu, above Settings. */
  beforeAccountMenu?: FrogBotComponent[];
  /** Add components before the login form's email and password fields. */
  beforeLogin?: FrogBotComponent[];
  /** Add components to the sidebar below the nav, outside its scroll, in the expanded sidebar and the rail. */
  afterNav?: FrogBotComponent[];
  /** Add components to the sidebar below the nav links and nav sections. */
  afterNavLinks?: FrogBotComponent[];
  /** Add components to the bottom sidebar rail, below Account and Settings. */
  afterBottomRail?: FrogBotComponent[];
  /** Add components to the bottom sidebar rail, above Account and Settings. */
  beforeBottomRail?: FrogBotComponent[];
  /** Add components to the sidebar header, left of the collapse button. */
  beforeSidebarClose?: FrogBotComponent[];
  /** Add components to the sidebar under the logo, above the nav, such as a tenant picker. */
  beforeNav?: FrogBotComponent[];
  /** Add components to the sidebar above the nav links. */
  beforeNavLinks?: FrogBotComponent[];
  /** Add components to the dashboard, below its content. */
  afterDashboard?: FrogBotComponent[];
  /** Add components to the dashboard, above its content. */
  beforeDashboard?: FrogBotComponent[];
  chat?: {
    /** Replace the composer's + button and its menu. It reads the composer with `useComposer`. */
    AddMenu?: FrogBotComponent;
    /** Add controls to the composer, after the + button. */
    afterAddMenu?: FrogBotComponent[];
    /** Replace the agent picker in the chat's title. It gets `selectedAgent` and `onAgentChange`. */
    AgentPicker?: FrogBotComponent;
    AssistantMessageActions?: FrogBotComponent;
    /** Add controls to the composer's right side, before the model picker. */
    beforeModelPicker?: FrogBotComponent[];
    Chat?: FrogBotComponent;
    /** Replace the chat's title in the top bar: the agent picker, then the chat's name. It gets
     *  `agentPicker` and `title`. */
    ChatTitle?: FrogBotComponent;
    /** Add items to the composer's + menu, after Add files and Slash commands. */
    composerMenuItems?: FrogBotComponent[];
    /** Viewers for files opened in the chat's side panel, tried before the built-in ones. */
    fileViewers?: ChatFileViewerConfig[];
    Greeting?: FrogBotComponent;
    /** Replace the composer's microphone button. It reads the composer with `useComposer`. */
    MicButton?: FrogBotComponent;
    /** Replace the model and effort picker. It gets the `ModelSelector` props. */
    ModelPicker?: FrogBotComponent;
    /** Replace the composer's send, stop and queue buttons. They read the composer with
     *  `useComposer`. */
    SendButton?: FrogBotComponent;
    UserMessageActions?: FrogBotComponent;
  };
  /** Component slots for admin branding. */
  graphics?: RootAdminGraphics;
  /** Add components above the admin panel's top bar, on every signed-in page. */
  header?: FrogBotComponent[];
  /** Replace the account menu's Log out item. */
  logout?: { Button?: FrogBotComponent };
  /** Replace the entire admin sidebar navigation. */
  Nav?: FrogBotComponent;
  /** The sidebar's top items, links or components, or a function of the page that returns them.
   *  Unset gives `defaultNavItems`: Search, then New chat when the person has an agent. Setting it
   *  replaces that default, and nothing is added to what you set. */
  navItems?: NavItem[] | NavItemsFunction;
  /** Sidebar sections below the items. Unset gives `defaultNavSections`: Agents, then Collections.
   *  Setting it replaces that default, and nothing is added to what you set. */
  navSections?: FrogBotComponent[];
  /** Wrap the admin panel in custom context providers. */
  providers?: ProviderComponent[];
  /** Add items to the account menu, after `afterAccountMenu`. */
  settingsMenu?: FrogBotComponent[];
  /** Replace, modify, or add top-level admin routes. */
  views?: AdminViews;
}

/** `admin.components.chat` in the built config: the app's own parts, plus what its agents' tools and
 *  artifact kinds add. */
export type BuiltChatComponents = NonNullable<RootAdminComponents['chat']> & {
  artifactKinds?: Record<string, { Component: FrogBotComponent }>;
  toolComponents?: Record<string, Record<string, FrogBotComponent>>;
  toolPanels?: Record<string, Record<string, true | 'auto'>>;
};

/** A viewer for files of some media types in the chat's side panel. */
export type ChatFileViewerConfig = {
  /** The most it shows before it says what it left out; its component reads them from `caps`. */
  caps?: { bytes?: number; columns?: number; pages?: number; rows?: number };
  /** A client component that gets `{ file, caps }`, where `file` is `{ blob, mediaType, name, url }`. */
  Component: FrogBotComponent;
  /** The media types it shows: exact types, or `type/*` wildcards. */
  mime: string | string[];
};

export interface RootAdminConfig {
  /**
   * Signs a browser on this computer straight in when the FrogBot CLI runs the app (`frogbot dev`,
   * `frogbot up`), as the first user in the admin collection or the one named here. `{}` turns it on.
   * It is always off for `frogbot start`, `frogbot up --autostart` and deploys, and for an admin
   * collection that disables the local strategy and doesn't take sign-in (no `signIn` methods and no
   * sign-in plugin such as SAML).
   *
   * @default false
   */
  autoLogin?:
    | false
    | {
        /** Email address of the user to sign in as. */
        email?: string;
        /** Username of the user to sign in as, for collections with `loginWithUsername`. Used when `email` isn't set. */
        username?: string;
      };
  /**
   * Refresh the admin user's token before it expires instead of asking them to stay logged in.
   *
   * @default false
   */
  autoRefresh?: boolean;
  /** Options for the admin chat view. */
  chat?: {
    /**
     * Where link rows in the admin chat load a site's icon when the tool result carries none: an
     * `https` URL with `{host}`, which becomes the link's host without `www.`. `false` turns off the
     * icon service; rows still show an icon their tool result carries.
     *
     * @default 'https://www.google.com/s2/favicons?domain={host}&sz=32'
     */
    faviconUrl?: string | false;
  };
  dashboard?: DashboardConfig;
  /**
   * Dates: the date-fns pattern every view writes a date field in when the field sets no
   * `admin.date.displayFormat`, such as `'dd/MM/yyyy'`. Unset, views write FrogBot's short form:
   * "Today" and "Tomorrow" for near days, "Dec 11" otherwise. The calendar's own labels don't use it.
   */
  dateFormat?: string;
  /**
   * Dates: the time zones a date field with `timezone: true` offers, and the zone admin pages
   * render dates in before the browser has reported the viewer's own.
   */
  timezones?: NonNullable<PayloadConfig['admin']>['timezones'];
  /**
   * Dates: the first day of the week, `0` for Sunday to `6` for Saturday, for every calendar,
   * timeline and date picker FrogBot renders. A field's `admin.date.overrides.calendarStartDay`
   * still wins for that field's picker.
   *
   * @default the admin language's first day of the week
   */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  importMap?: {
    /** Regenerate the admin import map on boot. */
    autoGenerate?: boolean;
  };
  livePreview?: RootLivePreviewConfig;
  /**
   * Collection slug that powers admin access. FrogBot may derive this from
   * a role-marked auth collection later; explicit slug stays as the override.
   */
  user?: string;
  /**
   * How the admin draws a person who has no `avatarField()` photo. `'default'` shows their
   * initials; `'gravatar'` asks gravatar.com for the picture of their email address, sending a hash
   * of it. A `Component` you set is rendered as written.
   *
   * @default 'default'
   */
  avatar?: 'default' | 'gravatar' | { Component: FrogBotComponent };
  /** Component slots for admin branding and injected UI. */
  components?: RootAdminComponents;
  /**
   * Components to keep in the import map although no slot names them, for plugins that render a
   * component by path.
   */
  dependencies?: NonNullable<PayloadConfig['admin']>['dependencies'];
  /** Metadata for generated/admin surfaces. */
  meta?: RootAdminMetaConfig;
  /**
   * Restrict the Admin Panel theme to one of these values.
   *
   * @default 'all' // The theme can be configured by users
   */
  theme?: 'all' | 'dark' | 'light';
}

/**
 * Reference to a React component rendered by the admin panel.
 *
 * Either an import path (`'@app/components/Banner#Banner'`) or an object with
 * `path` plus optional `clientProps` / `serverProps`.
 */
export type FrogBotComponent<TProps extends object = Record<string, unknown>> =
  CustomComponent<TProps>;

/**
 * Icon for a collection, navigation item, or settings page: a built-in icon
 * name (`'robot'`) or a component (`'./src/components/Icon#Icon'`).
 */
export type AdminIcon = Exclude<FrogBotComponent, string> | (string & {}) | IconName;

type PayloadAdminComponents = NonNullable<NonNullable<PayloadConfig['admin']>['components']>;

/** Reference to a component that wraps the admin panel and renders `children`. */
export type ProviderComponent = NonNullable<PayloadAdminComponents['providers']>[number];

/** Top-level admin route overrides, keyed by view name (`account`, `dashboard`)
 *  or a custom path. */
export type AdminViews = NonNullable<PayloadAdminComponents['views']>;

/** A page in the admin settings area. */
export type SettingsEntry = {
  /** Label shown in the settings sidebar. */
  label: string;
  /** Route relative to `/settings`, e.g. `/billing`. */
  path: string;
  /** Component rendered for this page. */
  Component: FrogBotComponent;
  /** Icon shown next to the label. */
  icon?: AdminIcon;
  /** Who can see and open this page. */
  access?: Access;
};
