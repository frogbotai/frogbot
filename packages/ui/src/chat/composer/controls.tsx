'use client';

import { createContext, type ReactNode, use, useId } from 'react';

import { DropdownMenuItem } from '../../components/dropdown-menu.js';
import createLucideIcon from '../../icons/createLucideIcon.js';
import ArrowUpIcon from '../../icons/icons/ArrowUpIcon.js';
import { MicControl } from '../mic-control.js';
import { ComposerDictationContext } from './context.js';

const StopSquareIcon = createLucideIcon('StopSquare', [
  ['rect', { width: '20', height: '20', x: '2', y: '2', rx: '3' }],
]);

/** What the composer's controls read: a custom `AddMenu`, `MicButton` or `SendButton` gets it from `useComposer`. */
export type ComposerControls = {
  /** The composer takes no input, as while the chat loads; the default controls hide. */
  disabled: boolean;
  /** There is text or an attachment to send, and no upload is still running. */
  sendable: boolean;
  /** At least one attachment is still uploading. */
  uploading: boolean;
  /** A reply is running. */
  pending: boolean;
  /** A send goes to the queue instead of starting a turn. */
  queueing: boolean;
  /** Sends the prompt, or queues it while `queueing`. */
  submit: () => void;
  /** Stops the running reply. */
  stop: (() => void) | undefined;
  /** Adds files as attachments; absent when the app has no file uploads. */
  addFiles: ((files: File[]) => void) | undefined;
  /** Types `/` to open the command list; absent when the composer has text or there are no commands. */
  openCommands: (() => void) | undefined;
  /** Adds text at the end of the prompt, wherever the caret is, as the microphone does. */
  appendText: (text: string) => void;
  /**
   * Puts text where the person is typing, replacing any selected text, and focuses the prompt with
   * the caret after it. The text goes where the caret last was, or at the end if the prompt was
   * never focused.
   */
  insertText: (text: string) => void;
  /** Tells the composer the microphone is recording, so the row makes room for its recorder. */
  setRecording: (recording: boolean) => void;
  /** Reports a microphone failure to the chat's `onError`, which the admin shows as a toast. */
  reportError: (error: Error) => void;
  submitLabel: ReactNode;
  stopLabel: ReactNode;
};

const ComposerControlsContext = createContext<ComposerControls | undefined>(undefined);

export const ComposerControlsProvider = ComposerControlsContext;

/** An action asked for the prompt's focus; the + menu gives it back when it closes. */
export type PromptFocus = { requested: boolean; focus: () => void };

const PromptFocusContext = createContext<PromptFocus>({ requested: false, focus: () => {} });

export const PromptFocusProvider = PromptFocusContext;

export function usePromptFocus(): PromptFocus {
  return use(PromptFocusContext);
}

/** The composer's state and actions, for a custom `AddMenu`, `MicButton`, `SendButton` or menu item. */
export function useComposer(): ComposerControls {
  const controls = use(ComposerControlsContext);

  if (!controls) throw new Error('useComposer must be used inside the chat composer.');

  return controls;
}

export type ComposerMenuItemProps = {
  children: ReactNode;
  disabled?: boolean;
  icon?: ReactNode;
  onSelect: () => void;
};

/** An item in the composer's + menu, for `composerMenuItems`. */
export function ComposerMenuItem({ children, disabled, icon, onSelect }: ComposerMenuItemProps) {
  return (
    <DropdownMenuItem disabled={disabled} onSelect={onSelect}>
      {icon}
      {children}
    </DropdownMenuItem>
  );
}

/** The default `MicButton`: dictates or transcribes into the prompt at the caret when the app can. */
export function ComposerMicButton() {
  const { appendText, disabled, reportError, setRecording } = useComposer();
  const dictation = use(ComposerDictationContext);

  if (disabled) return null;

  return (
    <MicControl
      onError={reportError}
      onRecordingChange={setRecording}
      onText={dictation?.write ?? (({ partial, text }) => appendText(text + partial))}
    />
  );
}

/**
 * The default `SendButton`: always shown, and greyed out until there is something to send. While a
 * reply runs it becomes Stop, with a Queue button beside it once there is something to queue.
 */
export function ComposerSendButton() {
  const { disabled, pending, queueing, sendable, stop, stopLabel, submit, submitLabel, uploading } =
    useComposer();

  const uploadingId = useId();

  if (disabled) return null;

  const queue = queueing && sendable && (
    <button
      key="queue"
      type="button"
      onClick={submit}
      className="fb-composer__action fb-composer__queue fb-slide-up-1"
      aria-label="Queue message"
    >
      <ArrowUpIcon className="fb-composer__action-icon" />
    </button>
  );

  if (pending) {
    return (
      <>
        {queue}
        <button
          key="stop"
          type="button"
          onClick={(event) => {
            event.preventDefault();
            stop?.();
          }}
          className="fb-composer__action fb-composer__stop fb-slide-up-1"
          aria-label={typeof stopLabel === 'string' ? stopLabel : 'Stop response'}
        >
          <StopSquareIcon className="fb-composer__action-icon fb-composer__stop-icon" />
          <span className="fb-composer__sr-only">{stopLabel}</span>
        </button>
      </>
    );
  }

  if (queueing) return queue || null;

  const uploadingHint = uploading ? 'Waiting for attachments to finish uploading' : undefined;

  return (
    <button
      key="submit"
      type="submit"
      disabled={!sendable}
      title={uploadingHint}
      aria-busy={uploading || undefined}
      aria-describedby={uploading ? uploadingId : undefined}
      data-uploading={uploading ? '' : undefined}
      className="fb-composer__action fb-composer__submit fb-slide-up-1"
      aria-label={typeof submitLabel === 'string' ? submitLabel : 'Submit'}
    >
      <ArrowUpIcon className="fb-composer__action-icon" />
      <span className="fb-composer__sr-only">{submitLabel}</span>
      {uploadingHint && (
        <span id={uploadingId} className="fb-composer__sr-only">
          {uploadingHint}
        </span>
      )}
    </button>
  );
}
