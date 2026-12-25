'use client';

import { $getRoot, $getSelection, type LexicalEditor } from 'lexical';
import {
  type ComponentType,
  type DragEvent,
  type FormEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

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
} from './context.js';
import {
  type ComposerControls,
  ComposerControlsProvider,
  ComposerMicButton,
  ComposerSendButton,
  type PromptFocus,
  PromptFocusProvider,
} from './controls.js';
import { createComposerDictation, registerStrayDictation } from './dictation-node.js';
import { ComposerEditor } from './editor.js';
import { defaultComposerFeatures } from './features.js';
import { createComposerHistory, localStorageHistory } from './history.js';
import { $readPrompt, $writePrompt, type ComposerPrompt, emptyPrompt } from './prompt.js';
import { matchCommand } from './slash-menu.js';

/** What `ComposerHandle.attach` takes: a file to upload, or a stored file with its preview URL. */
export type ComposerAttachInput = File | { reference: FileReference; preview?: string };

/** A prompt about to be sent, with the attachments that go with it. */
export type ComposerSubmission = ComposerPrompt & { attachments: readonly ComposerAttachment[] };

/**
 * A send held back while a turn runs. A message's `keys` name the attachment cards the composer
 * keeps, hidden, until the entry is sent, edited back or removed.
 */
export type ComposerQueued =
  | {
      kind: 'message';
      prompt: ComposerPrompt;
      attachments: ComposerAttachment[];
      keys: number[];
    }
  | { kind: 'command'; command: ComposerCommand; input: string; text: string };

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
  stopContent: ReactNode;
  submitContent: ReactNode;
}

function toError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}

function hasDraggedFiles(event: DragEvent<HTMLFormElement>): boolean {
  const { dataTransfer } = event;

  if (!dataTransfer) return false;

  const types = dataTransfer.types ? Array.from(dataTransfer.types) : [];

  return types.includes('Files') || dataTransfer.files.length > 0;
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
  stopContent,
  submitContent,
}: ComposerProps) {
  const provider = useChatProvider();
  const commands = ownCommands ?? provider?.commands;
  const editorRef = useRef<LexicalEditor>(null);
  const [initialValue] = useState<ComposerPrompt>(() => ({ text: defaultValue, mentions: [] }));
  const [prompt, setPrompt] = useState(initialValue);
  const [history] = useState(() =>
    createComposerHistory(provider?.composerHistory ?? localStorageHistory),
  );

  const [dragging, setDragging] = useState(false);
  const [recording, setRecording] = useState(false);
  const [dictationShown, setDictationShown] = useState(false);
  const submitting = useRef(false);
  const attachments = useAttachments({ adapter, modelInputs, modelName });
  const sendable = Boolean(prompt.text.trim()) || attachments.toSend.length > 0 || dictationShown;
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

      if (
        !editor ||
        typed.text.trim() ||
        typed.mentions.length > 0 ||
        state.current.attachments.items.length > 0
      ) {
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

  const clearText = () => editorRef.current?.update(() => $writePrompt(emptyPrompt));

  const [dictation] = useState(() =>
    createComposerDictation(() => editorRef.current, setDictationShown),
  );

  useEffect(() => {
    const editor = editorRef.current;

    return editor ? registerStrayDictation(editor, dictation.claim) : undefined;
  }, [dictation]);

  const fail = (source: 'command' | 'dictation' | 'message') => (error: unknown) =>
    onError?.(toError(error), source);

  const runCommand = (command: ComposerCommand, input: string) => {
    const { queue } = state.current;

    if (command.queue && queue) {
      queue({
        kind: 'command',
        command,
        input,
        text: input ? `/${command.id} ${input}` : `/${command.id}`,
      });

      return;
    }

    void Promise.resolve()
      .then(() => command.execute(input))
      .catch(fail('command'));
  };

  const enqueue = (next: ComposerPrompt) => {
    const { attachments, queue } = state.current;

    if (!queue) return false;

    const filled = Boolean(next.text.trim()) || attachments.toSend.length > 0;

    if (!filled || attachments.uploading) return true;

    const keys = attachments.sendableKeys;

    attachments.hold(keys);
    history.add(next);
    clearText();
    queue({ kind: 'message', prompt: next, attachments: attachments.toSend, keys });

    return true;
  };

  const send = (next: ComposerPrompt) => {
    const current = state.current;
    const sent = current.attachments.sendableKeys;
    const filled = Boolean(next.text.trim()) || current.attachments.toSend.length > 0;

    if (!filled || current.pending || current.attachments.uploading) return;

    submitting.current = true;
    history.add(next);
    clearText();
    current.attachments.hold(sent);

    void new Promise<void>((resolve) => resolve(onSubmit(next, current.attachments.toSend)))
      .then(
        () => state.current.attachments.clear(sent),
        (error: unknown) => {
          fail('message')(error);
          restore(next, sent);
        },
      )
      .finally(() => {
        submitting.current = false;
      });
  };

  const restore = (next: ComposerPrompt, sent: number[]) => {
    const { attachments } = state.current;
    const typed = editorRef.current?.getEditorState().read($readPrompt) ?? emptyPrompt;
    const touched =
      Boolean(typed.text.trim()) ||
      typed.mentions.length > 0 ||
      attachments.items.some(
        (item) =>
          (Boolean(item.attachment) || item.state === 'uploading') && !sent.includes(item.key),
      );

    if (touched) {
      attachments.clear(sent);

      return;
    }

    attachments.release(sent);
    editorRef.current?.update(() => $writePrompt(next));
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();

    const editor = editorRef.current;

    if (!editor || disabled) return;

    if (dictation.finish()) {
      queueMicrotask(() => {
        editor.read(() => undefined);
        submit();
      });

      return;
    }

    const next = editor.getEditorState().read($readPrompt);
    const command = matchCommand(next.text, commands);

    if (command) {
      clearText();
      runCommand(command.command, command.input);

      return;
    }

    if (enqueue(next) || submitting.current) return;

    if (!onBeforeSubmit) {
      send(next);

      return;
    }

    submitting.current = true;

    void Promise.resolve()
      .then(() => onBeforeSubmit({ ...next, attachments: state.current.attachments.toSend }))
      .then(
        (handled) => {
          submitting.current = false;

          if (handled) clearText();
          else send(next);
        },
        (error: unknown) => {
          submitting.current = false;
          fail('command')(error);
        },
      );
  };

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

  const handleDrag = (event: DragEvent<HTMLFormElement>) => {
    if (disabled || !attachments.storage) {
      setDragging(false);

      return;
    }

    if (event.type === 'dragleave') {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);

      return;
    }

    if (!hasDraggedFiles(event)) {
      setDragging(false);

      return;
    }

    event.preventDefault();
    setDragging(true);
  };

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
    submitLabel: submitContent,
    stopLabel: stopContent,
  };

  return (
    <form
      className={['fb-composer', disabled && 'fb-composer--disabled', className]
        .filter(Boolean)
        .join(' ')}
      hidden={hidden}
      onSubmit={submit}
      onDragEnter={handleDrag}
      onDragOver={handleDrag}
      onDragLeave={handleDrag}
      onDrop={(event) => {
        setDragging(false);

        if (disabled || !attachments.storage || !hasDraggedFiles(event)) return;

        event.preventDefault();
        void attachments.add(Array.from(event.dataTransfer.files));
      }}
    >
      <AttachmentList
        items={attachments.items}
        onFocusComposer={promptFocus.focus}
        remove={attachments.remove}
        retry={attachments.retry}
        status={attachments.status}
      />
      <div
        className={[
          'fb-composer__gradient fb-glow',
          dragging && 'fb-composer__gradient--dragging fb-glow--active',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="fb-composer__gradient-container fb-glow__ring">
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
            <ComposerControlsProvider value={controls}>
              <PromptFocusProvider value={promptFocus}>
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
              </PromptFocusProvider>
            </ComposerControlsProvider>
          </div>
        </div>
      </div>
    </form>
  );
}
