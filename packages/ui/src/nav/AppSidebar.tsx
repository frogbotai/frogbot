'use client';

import {
  type ComponentType,
  createContext,
  createElement,
  Fragment,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { Tooltip } from '../components/tooltip.js';
import BrandFrogBotHeadIcon from '../icons/icons/BrandFrogBotHeadIcon.js';
import FolderIcon from '../icons/icons/FolderIcon.js';
import SidebarLeftIcon from '../icons/icons/SidebarLeftIcon.js';
import { type IconName, iconRegistry, isIconName } from '../icons/registry.js';
import { isRenderableNode } from '../lib/isRenderableNode.js';
import { AccountMenu } from './AccountMenu.js';
import { useActiveLink } from './activeLink.js';
import { useNavAdapter } from './adapter.js';
import { SidebarOpenContext } from './sidebarState.js';

export type AppSidebarNavItem = {
  icon?: ComponentType<{ className?: string; size: number }> | IconName | ReactNode;
  label: string;
  path: string;
};

export type AppSidebarProps = {
  accountEmail?: string;
  accountIcon?: ReactNode;
  accountName?: string;
  afterAccountMenu?: ReactNode;
  /** Below the nav, outside its scroll, such as Payload's `admin.components.afterNav`. */
  afterNav?: ReactNode;
  afterNavLinks?: ReactNode;
  afterBottomRail?: ReactNode;
  beforeAccountMenu?: ReactNode;
  /** Under the logo, above the nav, such as Payload's `admin.components.beforeNav`. */
  beforeNav?: ReactNode;
  beforeNavLinks?: ReactNode;
  beforeBottomRail?: ReactNode;
  beforeSidebarClose?: ReactNode;
  bottom?: ReactNode;
  currentPath: string;
  homePath: string;
  logo?: ReactNode;
  logout?: ReactNode;
  logoutPath?: string;
  /** The top items: links, or elements such as a Search button, in order. */
  navItems?: (AppSidebarNavItem | ReactElement)[];
  /** The account page; without it the bottom rail has no account menu. */
  accountPath?: string;
  sections?: ReactNode;
  settingsPath?: string;
  onNavigate: (path: string) => void;
  onToggle: () => void;
  open: boolean;
};

const baseClass = 'fb-app-sidebar';

const classes = (...values: (false | string | undefined)[]) => values.filter(Boolean).join(' ');

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

type SidebarLinks = {
  currentPath: string;
  homePath: string;
  onNavigate: (path: string) => void;
};

const SidebarLinksContext = createContext<SidebarLinks | undefined>(undefined);

export type SidebarNavLinkProps = {
  /** Marks the link active on its own page and below it; set when an item has its own rule. */
  active?: boolean;
  item: AppSidebarNavItem;
};

/**
 * A link that looks and behaves like the sidebar's built-in top items: icon, label while open,
 * tooltip on the collapsed rail. For a component in `navItems` that renders a link of its own.
 */
export function SidebarNavLink({ active: activeProp, item }: SidebarNavLinkProps) {
  const adapter = useNavAdapter();
  const links = useContext(SidebarLinksContext);
  const { labelsVisible, open } = useContext(SidebarOpenContext);
  const { Link } = adapter;
  const currentPath = links?.currentPath ?? adapter.pathname;
  const onNavigate = links?.onNavigate ?? adapter.navigate;
  const exact = item.path === links?.homePath;
  const chosen = useActiveLink(item.path, currentPath, {
    exact,
    skip: activeProp !== undefined,
  });

  const active = activeProp ?? chosen;
  const Icon =
    typeof item.icon === 'string'
      ? isIconName(item.icon)
        ? iconRegistry[item.icon]
        : FolderIcon
      : (item.icon ?? FolderIcon);

  return (
    <Tooltip delay={0} disabled={open} label={item.label} side="right">
      <Link
        aria-current={active ? 'page' : undefined}
        aria-label={item.label}
        className={classes(
          `${baseClass}__item`,
          'fb-slide-right-1',
          active && `${baseClass}__item--active`,
        )}
        href={item.path}
        onClick={(event) => {
          event.stopPropagation();
          if (!isPlainClick(event)) return;
          event.preventDefault();
          onNavigate(item.path);
        }}
      >
        {isRenderableNode(Icon)
          ? Icon
          : createElement(Icon as ComponentType<{ className?: string; size: number }>, {
              className: `${baseClass}__icon`,
              size: 24,
            })}
        {labelsVisible && <span className={`${baseClass}__label`}>{item.label}</span>}
      </Link>
    </Tooltip>
  );
}

function isLinkItem(item: AppSidebarNavItem | ReactElement): item is AppSidebarNavItem {
  return !isRenderableNode(item);
}

export function AppSidebar({
  accountEmail,
  accountIcon,
  accountName,
  accountPath,
  afterAccountMenu,
  afterBottomRail,
  afterNav,
  afterNavLinks,
  beforeAccountMenu,
  beforeBottomRail,
  beforeNav,
  beforeNavLinks,
  beforeSidebarClose,
  bottom,
  currentPath,
  homePath,
  logo,
  logout,
  logoutPath,
  navItems = [],
  onNavigate,
  onToggle,
  open,
  sections,
  settingsPath,
}: AppSidebarProps) {
  const [labelsVisible, setLabelsVisible] = useState(open);
  const [stripHovered, setStripHovered] = useState(false);

  useEffect(() => {
    setStripHovered(false);
    if (!open) {
      setLabelsVisible(false);

      return;
    }

    const timeout = setTimeout(() => setLabelsVisible(true), 100);

    return () => clearTimeout(timeout);
  }, [open]);

  const { Link } = useNavAdapter();

  const renderItem = (item: AppSidebarNavItem | ReactElement, index: number) =>
    isLinkItem(item) ? (
      <SidebarNavLink item={item} key={`${index}:${item.path}`} />
    ) : (
      <Fragment key={index}>{item}</Fragment>
    );

  const showToggleIcon = !open && stripHovered;
  const sidebarState = useMemo(() => ({ labelsVisible, open }), [labelsVisible, open]);
  const links = useMemo(
    () => ({ currentPath, homePath, onNavigate }),
    [currentPath, homePath, onNavigate],
  );

  return (
    <SidebarOpenContext.Provider value={sidebarState}>
      <SidebarLinksContext.Provider value={links}>
        <div
          className={classes(baseClass, !open && `${baseClass}--collapsed`)}
          data-collapsed={!open}
          onClick={!open ? onToggle : undefined}
          onMouseEnter={() => setStripHovered(true)}
          onMouseLeave={() => setStripHovered(false)}
          role="presentation"
        >
          <div className={`${baseClass}__header`}>
            {open ? (
              <Link
                aria-label="Home"
                className={`${baseClass}__logo fb-slide-right-1`}
                href={homePath}
                onClick={(event) => {
                  if (!isPlainClick(event)) return;

                  event.preventDefault();
                  onNavigate(homePath);
                }}
              >
                {logo || <BrandFrogBotHeadIcon size={40} />}
              </Link>
            ) : (
              <Tooltip delay={0} label="Open sidebar" side="right">
                <button
                  aria-label="Open sidebar"
                  className={classes(
                    `${baseClass}__logo`,
                    'fb-slide-right-1',
                    showToggleIcon && `${baseClass}__logo--toggle`,
                  )}
                  type="button"
                >
                  {showToggleIcon ? (
                    <SidebarLeftIcon className="fb-sidebar-toggle-icon" size={20} />
                  ) : (
                    logo || <BrandFrogBotHeadIcon size={40} />
                  )}
                </button>
              </Tooltip>
            )}
            {labelsVisible && (
              <div className={`${baseClass}__header-controls`}>
                {beforeSidebarClose}
                <button
                  aria-label="Close sidebar"
                  className={`${baseClass}__collapse fb-slide-left-1`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggle();
                  }}
                  type="button"
                >
                  <SidebarLeftIcon className="fb-sidebar-toggle-icon" size={20} />
                </button>
              </div>
            )}
          </div>

          {beforeNav != null && (
            <div className={`${baseClass}__slot ${baseClass}__slot--before-nav`}>{beforeNav}</div>
          )}

          <nav className={`${baseClass}__nav`}>
            {beforeNavLinks}
            {navItems.map(renderItem)}
            {open && sections}
            {afterNavLinks}
          </nav>

          {afterNav != null && (
            <div className={`${baseClass}__slot ${baseClass}__slot--after-nav`}>{afterNav}</div>
          )}

          <div className={`${baseClass}__spacer`} />
          <div
            className={`${baseClass}__bottom`}
            onClick={(event) => event.stopPropagation()}
            role="presentation"
          >
            {beforeBottomRail}
            {accountPath && (
              <AccountMenu
                accountPath={accountPath}
                afterMenuItems={afterAccountMenu}
                avatar={accountIcon}
                beforeMenuItems={beforeAccountMenu}
                email={accountEmail}
                logout={logout}
                logoutPath={logoutPath}
                name={accountName}
                onNavigate={onNavigate}
                settingsPath={settingsPath}
              >
                <Tooltip delay={0} disabled={open} label="Account" side="right">
                  <button
                    aria-label="Account"
                    className={classes(`${baseClass}__item`, 'fb-slide-right-1')}
                    onClick={(event) => event.stopPropagation()}
                    type="button"
                  >
                    {accountIcon != null ? (
                      accountIcon
                    ) : (
                      <FolderIcon className={`${baseClass}__icon`} size={24} />
                    )}
                    {labelsVisible && (
                      <span className={`${baseClass}__label`}>{accountName || 'Account'}</span>
                    )}
                  </button>
                </Tooltip>
              </AccountMenu>
            )}
            {bottom}
            {afterBottomRail}
          </div>
        </div>
      </SidebarLinksContext.Provider>
    </SidebarOpenContext.Provider>
  );
}
