'use client';

import { type ComponentProps, createContext, useContext, useState } from 'react';

import { useHotkey } from '../hooks/use-hotkey.js';
import { useIsMobile } from '../hooks/use-mobile.js';
import { Sheet, SheetContent, SheetTitle } from './sheet.js';
import { namesSlide } from './slide.js';

interface SidebarValue {
  isMobile: boolean;
  open: boolean;
  openMobile: boolean;
  setOpen: (open: boolean) => void;
  setOpenMobile: (open: boolean) => void;
  toggleSidebar: () => void;
}

const SidebarContext = createContext<SidebarValue | null>(null);

export function useSidebar() {
  const value = useContext(SidebarContext);
  if (!value) throw new Error('useSidebar must be used within SidebarProvider');

  return value;
}

export function SidebarProvider({
  children,
  className,
  defaultOpen = true,
  onOpenChange,
  open: controlledOpen,
  ...props
}: ComponentProps<'div'> & {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isMobile = useIsMobile();
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const [openMobile, setOpenMobile] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const toggleSidebar = () => (isMobile ? setOpenMobile(!openMobile) : setOpen(!open));
  useHotkey('b', toggleSidebar, { meta: true });

  return (
    <SidebarContext.Provider
      value={{ isMobile, open, openMobile, setOpen, setOpenMobile, toggleSidebar }}
    >
      <div className={`fb-sidebar-provider${className ? ` ${className}` : ''}`} {...props}>
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

export function Sidebar({
  children,
  className,
  side = 'left',
  ...props
}: ComponentProps<'aside'> & { side?: 'left' | 'right' }) {
  const { isMobile, open, openMobile, setOpenMobile } = useSidebar();
  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent className="fb-sidebar fb-sidebar--mobile" side={side}>
          <SheetTitle className="fb-sidebar__title">Sidebar</SheetTitle>
          {children}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <aside
      className={`fb-sidebar fb-sidebar--desktop${className ? ` ${className}` : ''}`}
      data-closed={!open}
      {...props}
    >
      {children}
    </aside>
  );
}

export function SidebarInset({ className, ...props }: ComponentProps<'main'>) {
  return <main className={`fb-sidebar__inset${className ? ` ${className}` : ''}`} {...props} />;
}

export function SidebarTrigger({ className, ...props }: ComponentProps<'button'>) {
  const { toggleSidebar } = useSidebar();

  return (
    <button
      {...props}
      aria-label="Toggle sidebar"
      className={
        namesSlide(className) ? className : `fb-slide-right-1${className ? ` ${className}` : ''}`
      }
      onClick={toggleSidebar}
      type="button"
    />
  );
}
