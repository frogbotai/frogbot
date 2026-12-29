'use client';

import type { ReactElement, ReactNode } from 'react';
import { cloneElement, useState } from 'react';

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../components/context-menu.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/dropdown-menu.js';
import DeleteIcon from '../icons/icons/DeleteIcon.js';
import DownloadIcon from '../icons/icons/DownloadIcon.js';
import MoreHorizontalIcon from '../icons/icons/MoreHorizontalIcon.js';
import PencilIcon from '../icons/icons/PencilIcon.js';

export type ChatRowMenuItemsProps = {
  onRename?: () => void;
  onExport?: () => void;
  onDelete?: () => void;
  context?: boolean;
};

export function ChatRowMenuItems({ context, onDelete, onExport, onRename }: ChatRowMenuItemsProps) {
  const Item = context ? ContextMenuItem : DropdownMenuItem;

  return (
    <>
      {onRename && (
        <Item onSelect={onRename}>
          <PencilIcon />
          <span>Rename</span>
        </Item>
      )}
      {onExport && (
        <Item onSelect={onExport}>
          <DownloadIcon />
          <span>Export</span>
        </Item>
      )}
      {onDelete && (
        <Item className="fb-chat-row-actions__delete" onSelect={onDelete}>
          <DeleteIcon />
          <span>Delete</span>
        </Item>
      )}
    </>
  );
}

export type ChatRowActionsProps = {
  children: ReactElement<{ children?: ReactNode; className?: string }>;
  onRename?: () => void;
  onExport?: () => void;
  onDelete?: () => void;
};

export function ChatRowActions({ children, onDelete, onExport, onRename }: ChatRowActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const open = menuOpen || contextOpen;

  if (!onRename && !onExport && !onDelete) return children;

  const rowClassName = [
    children.props.className,
    'fb-chat-row-actions__row',
    open ? 'fb-chat-row-actions__row--open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const row = cloneElement(
    children,
    { className: rowClassName },
    children.props.children,
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} modal>
      <DropdownMenuTrigger asChild>
        <button
          aria-label="Chat actions"
          className={`fb-chat-row-actions__trigger fb-slide-up-1${menuOpen ? ' fb-chat-row-actions__trigger--open' : ''}`}
          onClick={(event) => event.stopPropagation()}
          type="button"
        >
          <MoreHorizontalIcon />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          if (document.activeElement !== document.body) event.preventDefault();
        }}
        side="bottom"
      >
        <ChatRowMenuItems onDelete={onDelete} onExport={onExport} onRename={onRename} />
      </DropdownMenuContent>
    </DropdownMenu>,
  );

  return (
    <ContextMenu onOpenChange={setContextOpen}>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent>
        <ChatRowMenuItems context onDelete={onDelete} onExport={onExport} onRename={onRename} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
