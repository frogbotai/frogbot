'use client';

import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { clampSidePanelWidth, useResizeHandle } from '../components/side-panel-resize.js';
import { useIsMobile } from '../hooks/use-mobile.js';
import { useNavAdapter } from './adapter.js';
import { AppSidebar, type AppSidebarProps } from './AppSidebar.js';
import { MobileNavToggle } from './MobileNavToggle.js';
import { getNavShellState } from './navShellState.js';
import {
  maxNavWidth,
  NAV_WIDTH,
  readNavWidth,
  shownNavWidth,
  useViewportWidth,
} from './navWidth.js';
import { SidebarDrawerContext } from './sidebarState.js';
import { useDrawerModal } from './useDrawerModal.js';

/**
 * The key the shell saves its desktop state under, as `{ open, width }`: `width` is the open
 * sidebar's chosen width in px, and `null` once reset to the default.
 */
export const NAV_PREFERENCE_KEY = 'nav';

const NAV_OPEN_WIDTH_PROPERTY = '--frogbot-nav-open-width';

export type NavShellProps = Omit<
  AppSidebarProps,
  'currentPath' | 'onNavigate' | 'onToggle' | 'open'
> & {
  /**
   * Replaces `AppSidebar`, such as a Settings sidebar. The rail then never collapses on desktop,
   * and the host's open state follows `initialOpen`, so `AppSidebar` returns as it was saved.
   */
  children?: ReactNode;
  /** The saved desktop state; the sidebar starts open without it. */
  initialOpen?: boolean;
  /** The saved width of the open desktop sidebar in px, kept within 240 to 400; 272 without it. */
  initialWidth?: number;
  /** Extra classes for the scroll container, for a host layout that styles it. */
  scrollClassName?: string;
};

/**
 * `AppSidebar`, or the `children` that replace it, in a shell: a rail that collapses on desktop,
 * resizes from its inline-end edge while open there (never so wide the page drops under 920px,
 * when the window allows; the width variable on the parent is written on release, because writing
 * it restyles the whole page), and below 768px a modal drawer that traps focus, locks page scroll,
 * and closes on Escape or a backdrop tap. The shell renders its own drawer toggle unless the host
 * supplies `drawer`.
 */
export function NavShell({
  children,
  initialOpen,
  initialWidth,
  scrollClassName,
  ...sidebar
}: NavShellProps) {
  const { drawer: hostDrawer, navigate, pathname, preferences } = useNavAdapter();
  const [ownOpen, setOwnOpen] = useState(false);
  const drawer = hostDrawer ?? { open: ownOpen, setOpen: setOwnOpen, hydrated: true };
  const { hydrated, open: drawerOpen, ref, setOpen: setDrawerOpen } = drawer;
  const isMobile = useIsMobile();

  const [desktopOpen, setDesktopOpen] = useState(() =>
    hydrated && !isMobile && hostDrawer ? drawerOpen : (initialOpen ?? true),
  );

  const replaced = children !== undefined;
  const open = isMobile ? drawerOpen : replaced || desktopOpen;
  const navState = getNavShellState(isMobile, open);

  const hostOpen = replaced ? initialOpen : desktopOpen;

  useLayoutEffect(() => {
    if (hydrated && !isMobile && hostOpen !== undefined && drawerOpen !== hostOpen) {
      setDrawerOpen(hostOpen);
    }
  }, [hostOpen, hydrated, isMobile, drawerOpen, setDrawerOpen]);

  useEffect(() => {
    if (isMobile) setDrawerOpen(false);
  }, [isMobile, pathname, setDrawerOpen]);

  const drawerRef = useRef<HTMLElement>(null);
  const modal = navState === 'mobile-nav-open';
  const resizable = navState === 'desktop-nav-open';

  const [chosenWidth, setChosenWidth] = useState(() => readNavWidth(initialWidth));
  const viewport = useViewportWidth();
  const maxWidth = maxNavWidth(viewport);
  const shellWidth = shownNavWidth(chosenWidth, viewport);

  const [heldWidth, setHeldWidth] = useState<number>();
  const width = heldWidth ?? shellWidth;

  if (!resizable && heldWidth !== undefined) setHeldWidth(undefined);

  const savePreference = (next: { open?: boolean; width?: number | null }) => {
    const open = next.open ?? (replaced ? (initialOpen ?? true) : desktopOpen);
    const saved = next.width === undefined ? chosenWidth : next.width;

    void preferences.set(
      NAV_PREFERENCE_KEY,
      saved === undefined ? { open } : { open, width: saved },
    );
  };

  const resize = useResizeHandle({
    clamp: (next) => clampSidePanelWidth(next, { max: maxWidth, min: NAV_WIDTH.min }),
    edge: 'inline-end',
    onCommit: (next) => savePreference({ width: next }),
    onResize: setChosenWidth,
    panelRef: drawerRef,
    width: shellWidth,
  });

  useLayoutEffect(() => {
    const parent = drawerRef.current?.parentElement;

    if (resizable) parent?.style.setProperty(NAV_OPEN_WIDTH_PROPERTY, `${width}px`);
    else parent?.style.removeProperty(NAV_OPEN_WIDTH_PROPERTY);
  }, [resizable, width]);

  useEffect(() => {
    const parent = drawerRef.current?.parentElement;

    return () => {
      if (!parent?.querySelector(':scope > .fb-nav-shell')) {
        parent?.style.removeProperty(NAV_OPEN_WIDTH_PROPERTY);
      }
    };
  }, []);

  const toggleRef = useRef<HTMLButtonElement>(null);

  useDrawerModal({
    active: modal,
    onClose: () => setDrawerOpen(false),
    ref: drawerRef,
    toggle: hostDrawer ? hostDrawer.toggle : () => toggleRef.current,
  });

  const closeDrawer = useCallback(() => {
    if (isMobile) setDrawerOpen(false);
  }, [isMobile, setDrawerOpen]);

  return (
    <SidebarDrawerContext.Provider value={closeDrawer}>
      {!hostDrawer && (
        <MobileNavToggle navState={navState} onOpen={() => setDrawerOpen(true)} ref={toggleRef} />
      )}
      {modal && (
        <div aria-hidden className="fb-nav-backdrop" onClick={() => setDrawerOpen(false)} />
      )}
      <aside
        aria-label={modal ? 'Navigation' : undefined}
        aria-modal={modal || undefined}
        className="fb-nav-shell"
        data-nav-hydrated={hydrated || undefined}
        data-nav-state={navState}
        ref={drawerRef}
        role={modal ? 'dialog' : undefined}
        style={
          resizable
            ? ({ [NAV_OPEN_WIDTH_PROPERTY]: `${shellWidth}px` } as CSSProperties)
            : undefined
        }
      >
        <div
          className={['fb-nav-shell__scroll', scrollClassName].filter(Boolean).join(' ')}
          ref={ref}
        >
          <div className="fb-nav">
            {children ?? (
              <AppSidebar
                {...sidebar}
                currentPath={pathname}
                onNavigate={navigate}
                onToggle={() => {
                  if (isMobile) {
                    setDrawerOpen(!drawerOpen);

                    return;
                  }

                  const next = !desktopOpen;

                  setDesktopOpen(next);
                  setDrawerOpen(next);
                  savePreference({ open: next });
                }}
                open={open}
              />
            )}
          </div>
        </div>
        {resizable && (
          <div
            aria-label="Resize navigation"
            aria-orientation="vertical"
            aria-valuemax={maxWidth}
            aria-valuemin={NAV_WIDTH.min}
            aria-valuenow={shellWidth}
            className="fb-nav-shell__resize"
            onDoubleClick={() => {
              setChosenWidth(undefined);
              savePreference({ width: null });
            }}
            onGotPointerCapture={() => setHeldWidth(shellWidth)}
            onLostPointerCapture={() => setHeldWidth(undefined)}
            role="separator"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a focusable separator is the WAI-ARIA window splitter widget
            tabIndex={0}
            title="Drag to resize, double-click to reset"
            {...resize}
          />
        )}
      </aside>
    </SidebarDrawerContext.Provider>
  );
}
