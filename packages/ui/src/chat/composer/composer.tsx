'use client';

import { $getRoot, $getSelection, type LexicalEditor } from 'lexical';
import {
  type ComponentType,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { useFileDrop } from '../../components/use-file-drop.js';
import type { ChatPlatformAdapter } from '../adapter.js';
import {
  AttachmentList,
  type ComposerAttachment,
  type ComposerModelInput,
  type FileReference,
  useAttachments,
} from '../attachments.js';
import { useChatProvider } from '../provider.js';
import { ComposerAddMenu } from './add-menu.js';
import {
  type ComposerCommand,
  ComposerDictationContext,
  type ComposerEditorContextValue,
  type ComposerQueued,
  type ComposerSubmission,
} from './context.js';
import {
  type ComposerControls,
  ComposerControlsContext,
  ComposerMicButton,
  ComposerSendButton,
  type PromptFocus,
  PromptFocusContext,
} from './controls.js';
import { createComposerDictation, registerStrayDictation } from './dictation-node.js';
import { ComposerEditor } from './editor.js';
import { defaultComposerFeatures } from './features.js';
import { createComposerHistory, localStorageHistory } from './history.js';
import {
  $readPrompt,
  $writePrompt,
  type ComposerPrompt,
  emptyPrompt,
  hasContent,
} from './prompt.js';
import { useComposerSend } from './use-composer-send.js';

/** What `ComposerHandle.attach` takes: a file to upload, or a stored file with its preview URL. */
export type ComposerAttachInput = File | { reference: FileReference; preview?: string };

export interface ComposerHandle {
  /** Writes a queued entry back into an empty composer; `false`, doing nothing, if it has content. */
  edit: (entry: ComposerQueued) => boolean;
  /** Drops a queued entry's held attachment cards. */
  discard: (entry: ComposerQueued) => void;
  /** Replaces the prompt's text, keeping attachments, and focuses the composer. */
  fill: (text: string) => void;
  /** Moves focus to the prompt, keeping what is typed. */
  focus: () => void;
  /**
   * Adds attachments and focuses the prompt: a `File` is uploaded, a `FileReference` names a file
   * already stored, shown with `preview`. `false`, doing nothing, without file storage.
   */
  attach: (items: readonly ComposerAttachInput[]) => boolean;
}

export interface ComposerProps {
  /** Replaces the + button and its menu; reads the composer with `useComposer`. */
  AddMenu?: ComponentType<{ children?: ReactNode }>;
  /** Items in the + menu after "Add files or photos" and "Slash commands". */
  menuItems?: ReactNode;
  /** Controls after the + button. */
  afterAddMenu?: ReactNode;
  /** Controls on the right, before the model picker. */
  beforeModelPicker?: ReactNode;
  /** The model picker, right of `beforeModelPicker`. */
  modelPicker?: ReactNode;
  /** Replaces the microphone button; reads the composer with `useComposer`. */
  MicButton?: ComponentType;
  /** Replaces the send, stop and queue buttons; reads the composer with `useComposer`. */
  SendButton?: ComponentType;
  adapter?: ChatPlatformAdapter;
  'aria-label'?: string;
  autoFocus?: boolean;
  className?: string;
  /** The `/` commands; defaults to the `ChatProvider`'s. */
  commands?: readonly ComposerCommand[];
  defaultValue?: string;
  disabled?: boolean;
  hidden?: boolean;
  modelInputs?: readonly ComposerModelInput[];
  modelName?: string;
  onBeforeSubmit?: (prompt: ComposerSubmission) => boolean | Promise<boolean>;
  /**
   * Called when a send, `onBeforeSubmit`, a command or the microphone fails; `source` is `'message'`
   * for a send and `'dictation'` for the microphone.
   */
  onError?: (error: Error, source: 'command' | 'dictation' | 'message') => void;
  onFilledChange?: (filled: boolean) => void;
  /** Takes sends and `queue` commands while `queueing`; without it they wait as before. */
  onQueue?: (entry: ComposerQueued) => void;
  onStop?: () => void;
  onSubmit: (prompt: ComposerPrompt, attachments: ComposerAttachment[]) => void | Promise<void>;
  pending?: boolean;
  placeholder?: string;
  /** Whether a send goes to `onQueue`; defaults to `pending`. */
  queueing?: boolean;
  ref?: Ref<ComposerHandle>;
}

function toError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

export function Composer({
  AddMenu = ComposerAddMenu,
  menuItems,
  afterAddMenu,
  beforeModelPicker,
  modelPicker,
  MicButton = ComposerMicButton,
  SendButton = ComposerSendButton,
  adapter,
  'aria-label': ariaLabel = 'Message',
  autoFocus,
  className,
  commands: ownCommands,
  defaultValue = '',
  disabled,
  hidden,
  modelInputs,
  modelName,
  onBeforeSubmit,
  onError,
  onFilledChange,
  onQueue,
  onStop,
  onSubmit,
  pending = false,
  placeholder,
  queueing = pending,
  ref,
}: ComposerProps) {
  const provider = useChatProvider();
  const commands = ownCommands ?? provider?.commands;
  const editorRef = useRef<LexicalEditor>(null);
  const [initialValue] = useState<ComposerPrompt>(() => ({ text: defaultValue, mentions: [] }));
  const [prompt, setPrompt] = useState(initialValue);
  const [history] = useState(() =>
    createComposerHistory(provider?.composerHistory ?? localStorageHistory),
  );

  const [recording, setRecording] = useState(false);
  const [dictationShown, setDictationShown] = useState(false);
  const attachments = useAttachments({ adapter, modelInputs, modelName });
  const sendable = hasContent(prompt, attachments.toSend) || dictationShown;
  const state = useRef({ attachments, pending, queue: queueing ? onQueue : undefined });

  state.current = { attachments, pending, queue: queueing ? onQueue : undefined };

  const filledChange = useRef(onFilledChange);

  filledChange.current = onFilledChange;

  useEffect(() => {
    filledChange.current?.(sendable);
  }, [sendable]);

  useImperativeHandle(ref, () => ({
    edit: (entry) => {
      const editor = editorRef.current;
      const typed = editor?.getEditorState().read($readPrompt) ?? emptyPrompt;

      if (!editor || typed.text.trim() || state.current.attachments.items.length > 0) {
        return false;
      }

      if (entry.kind === 'message') state.current.attachments.release(entry.keys);

      editor.update(() =>
        $writePrompt(entry.kind === 'message' ? entry.prompt : { text: entry.text, mentions: [] }),
      );

      return true;
    },
    discard: (entry) => {
      if (entry.kind === 'message') state.current.attachments.clear(entry.keys);
    },
    fill: (text) => {
      const editor = editorRef.current;

      editor?.update(() => $writePrompt({ text, mentions: [] }));
      editor?.focus();
    },
    focus: () => {
      editorRef.current?.getRootElement()?.focus();
      editorRef.current?.focus();
    },
    attach: (items) => {
      const { attachments: current } = state.current;

      if (!current.storage) return false;

      const files = items.filter((item): item is File => item instanceof File);

      for (const item of items) {
        if (!(item instanceof File)) current.addReference(item.reference, item.preview);
      }

      if (files.length) void current.add(files);
      editorRef.current?.focus();

      return true;
    },
  }));

  const [dictation] = useState(() =>
    createComposerDictation(() => editorRef.current, setDictationShown),
  );

  useEffect(() => {
    const editor = editorRef.current;

    return editor ? registerStrayDictation(editor, dictation.claim) : undefined;
  }, [dictation]);

  const fail = (source: 'command' | 'dictation' | 'message') => (error: unknown) =>
    onError?.(toError(error), source);

  const { runCommand, submit } = useComposerSend({
    commands,
    dictation,
    disabled,
    editorRef,
    fail,
    history,
    onBeforeSubmit,
    onSubmit,
    state,
  });

  const context: ComposerEditorContextValue = {
    submit,
    commands,
    runCommand,
    mentionSources: provider?.mentionSources,
    escape: () => {
      if (!state.current.pending || !onStop) return false;

      onStop();

      return true;
    },
    history,
    attachments: {
      add: (files) => void attachments.add(files),
      addPaste: attachments.addPaste,
      storage: attachments.storage,
    },
  };

  const drop = useFileDrop({
    disabled: disabled || !attachments.storage,
    onFiles: (files) => void attachments.add(files),
  });

  const slashable = !prompt.text.trim() && (commands ?? []).some((command) => !command.disabled);

  const [promptFocus] = useState<PromptFocus>(() => ({
    requested: false,
    focus: () => {
      editorRef.current?.getRootElement()?.focus();
      editorRef.current?.focus();
    },
  }));

  const openCommands = () => {
    const editor = editorRef.current;

    promptFocus.requested = true;

    editor?.update(() => $writePrompt({ text: '/', mentions: [] }));
    editor?.focus();
  };

  const appendText = (text: string) => {
    if (disabled) return;

    editorRef.current?.update(() => {
      $getRoot().selectEnd().insertRawText(text);
    });
  };

  const insertText = (text: string) => {
    const editor = editorRef.current;

    if (disabled || !editor) return;

    editor.update(() => {
      ($getSelection() ?? $getRoot().selectEnd()).insertRawText(text);
    });

    promptFocus.requested = true;

    editor.focus();
  };

  const controls: ComposerControls = {
    disabled: Boolean(disabled),
    sendable: sendable && !attachments.uploading,
    uploading: attachments.uploading,
    pending,
    queueing: queueing && Boolean(onQueue),
    submit: () => submit(),
    stop: onStop,
    addFiles: attachments.storage ? (files) => void attachments.add(files) : undefined,
    openCommands: slashable ? openCommands : undefined,
    appendText,
    insertText,
    setRecording,
    reportError: fail('dictation'),
  };

  return (
    <form
      className={['fb-composer', disabled && 'fb-composer--disabled', className]
        .filter(Boolean)
        .join(' ')}
      hidden={hidden}
      onSubmit={submit}
      {...drop.dropProps}
    >
      <AttachmentList
        items={attachments.items}
        onFocusComposer={promptFocus.focus}
        remove={attachments.remove}
        retry={attachments.retry}
        status={attachments.status}
      />
      <div
        className={['fb-composer__gradient fb-glow', drop.over && 'fb-glow--active']
          .filter(Boolean)
          .join(' ')}
      >
        <div className="fb-glow__ring">
          <div className="fb-composer__panel">
            <ComposerEditor
              ariaLabel={ariaLabel}
              autoFocus={autoFocus}
              className="fb-composer__input"
              context={context}
              disabled={disabled}
              editorRef={editorRef}
              features={provider?.composerFeatures ?? defaultComposerFeatures}
              initialValue={initialValue.text ? initialValue : undefined}
              onChange={setPrompt}
              placeholder={placeholder}
            />
            <ComposerControlsContext value={controls}>
              <PromptFocusContext value={promptFocus}>
                <ComposerDictationContext value={dictation}>
                  <div
                    className={`fb-composer__controls${recording ? ' fb-composer__controls--recording' : ''}`}
                  >
                    <div className="fb-composer__start">
                      <AddMenu>{menuItems}</AddMenu>
                      <div className="fb-composer__extras" hidden={recording}>
                        {afterAddMenu}
                      </div>
                    </div>
                    <div className="fb-composer__end">
                      <div className="fb-composer__extras" hidden={recording}>
                        {beforeModelPicker}
                        {modelPicker}
                      </div>
                      <MicButton />
                      <SendButton />
                    </div>
                  </div>
                </ComposerDictationContext>
              </PromptFocusContext>
            </ComposerControlsContext>
          </div>
        </div>
      </div>
    </form>
  );
}
