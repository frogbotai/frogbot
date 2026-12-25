'use client';

import { Children, type ReactNode, use, useRef, useState } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/dropdown-menu.js';
import { Tooltip } from '../../components/tooltip.js';
import AttachmentIcon from '../../icons/icons/AttachmentIcon.js';
import PlusSignIcon from '../../icons/icons/PlusSignIcon.js';
import TerminalIcon from '../../icons/icons/TerminalIcon.js';
import { useTriggerTooltip } from '../use-trigger-tooltip.js';
import { PromptFocusContext, useComposer } from './controls.js';

export type ComposerAddMenuProps = {
  /** Items after "Add files or photos" and "Slash commands", such as `ComposerMenuItem`s. */
  children?: ReactNode;
};

/**
 * The default `AddMenu`: the composer's + button. It opens the file picker, or a menu once there is
 * more than files to offer. "Add files or photos" shows when the app has file uploads, and "Slash
 * commands" when the composer is empty and there are commands. Its tooltip names what a click does.
 */
export function ComposerAddMenu({ children }: ComposerAddMenuProps) {
  const { addFiles: onFiles, disabled, openCommands: onCommands } = useComposer();
  const items = Children.toArray(children);
  const input = useRef<HTMLInputElement>(null);
  const promptFocus = use(PromptFocusContext);
  const hasMenu = Boolean(onCommands) || items.length > 0;
  const [menuOpen, setMenuOpen] = useState(false);
  const tip = useTriggerTooltip(menuOpen);

  if (menuOpen && !hasMenu) setMenuOpen(false);

  if (!onFiles && !hasMenu) return null;

  const fileInput = onFiles && (
    <input
      ref={input}
      type="file"
      multiple
      tabIndex={-1}
      className="fb-composer-add__input"
      onChange={(event) => {
        onFiles(Array.from(event.target.files ?? []));
        event.target.value = '';
      }}
    />
  );

  const trigger = (label: string, onClick?: () => void) => (
    <Tooltip fallbackSide="right" label={label} {...tip.tooltip}>
      <button
        type="button"
        disabled={disabled}
        aria-label={label}
        onClick={onClick}
        className="fb-composer-add__button fb-slide-up-1"
      >
        <PlusSignIcon className="fb-composer-add__icon" />
      </button>
    </Tooltip>
  );

  if (!hasMenu) {
    return (
      <>
        {fileInput}
        {trigger('Add files', () => input.current?.click())}
      </>
    );
  }

  return (
    <>
      {fileInput}
      <DropdownMenu
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (open) promptFocus.requested = false;
        }}
      >
        <DropdownMenuTrigger asChild>{trigger('Add files and more')}</DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          className="fb-composer-add__content"
          onCloseAutoFocus={(event) => {
            tip.onCloseAutoFocus();
            if (!promptFocus.requested) return;

            promptFocus.requested = false;
            event.preventDefault();
            promptFocus.focus();
          }}
        >
          {onFiles && (
            <DropdownMenuItem onSelect={() => input.current?.click()}>
              <AttachmentIcon />
              Add files or photos
            </DropdownMenuItem>
          )}
          {onCommands && (
            <DropdownMenuItem onSelect={onCommands}>
              <TerminalIcon />
              Slash commands
            </DropdownMenuItem>
          )}
          {(onFiles || onCommands) && items.length > 0 && <DropdownMenuSeparator />}
          {items}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
