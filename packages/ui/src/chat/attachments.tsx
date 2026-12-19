'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import { ChatAdapterError, type ChatPlatformAdapter } from './adapter.js';
import { AttachmentCard, type AttachmentCardState } from './attachment-card.js';
import {
  type AttachmentKind,
  attachmentKind,
  type AttachmentMediaKind,
  extensionLabel,
  isMediaKind,
  isUploadBlocked,
  officeKind,
  typeLabel,
} from './attachment-kind.js';
import { localFileEntry } from './panel/entries.js';

export type FileReference = {
  id: string | number;
  filename: string;
  mediaType: string;
  origin?: 'paste';
};

export type PasteAttachment = {
  filename: string;
  text: string;
  type: 'paste';
};

export type ComposerAttachment = FileReference | PasteAttachment;

export type ComposerModelInput = AttachmentMediaKind | 'text';

type AttachmentItem = {
  key: number;
  name: string;
  size?: number;
  kind: AttachmentKind;
  state: AttachmentCardState;
  origin?: 'paste';
  reason?: string;
  preview?: string;
  text?: string;
  source?: File;
  attachment?: ComposerAttachment;
  held?: boolean;
};

type AttachmentDraft = Omit<AttachmentItem, 'key'>;

const PASTE_NAME = 'Pasted text';

const MEDIA_WORDS: Record<AttachmentMediaKind, string> = {
  image: 'images',
  audio: 'audio',
  video: 'video',
  pdf: 'PDFs',
};

const UNSUPPORTED = "this file type isn't supported";

const UNREADABLE = "This file couldn't be read.";

function attachedMessage({ name, kind, origin }: AttachmentDraft): string {
  if (origin === 'paste') return `${name} attached`;

  return kind === 'text' ? `${name} attached as text` : `${name} attached`;
}

function uploadErrorReason(error: unknown): string | undefined {
  return error instanceof Error && error.message ? error.message : undefined;
}

function adapterErrorCode(error: unknown) {
  return error instanceof ChatAdapterError ? error.code : undefined;
}

function cardLabel({ name, kind, origin, source }: AttachmentItem): string | undefined {
  if (kind !== 'text') return extensionLabel(name);

  return typeLabel({ filename: name, mediaType: source?.type, origin });
}

export function useAttachments({
  adapter,
  modelInputs,
  modelName,
}: {
  adapter?: ChatPlatformAdapter;
  modelInputs?: readonly ComposerModelInput[];
  modelName?: string;
}) {
  const nextKey = useRef(0);
  const removed = useRef(new Set<number>());
  const [all, setItems] = useState<AttachmentItem[]>([]);
  const items = all.filter((item) => !item.held);
  const [classifying, setClassifying] = useState(0);
  const [status, setStatus] = useState('');
  const storage = Boolean(adapter?.uploadAttachment);

  const update = (key: number, changes: Partial<AttachmentItem>) =>
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...changes } : item)),
    );

  const refusalMessage = ({
    name,
    kind,
    reason,
  }: Pick<AttachmentDraft, 'name' | 'kind' | 'reason'>) => {
    if (reason === UNREADABLE) return `${name} won't be sent: this file couldn't be read`;

    if (!reason || !isMediaKind(kind)) return `${name} won't be sent: ${UNSUPPORTED}`;

    return `${name} won't be sent: ${modelName ?? 'this model'} can't read ${MEDIA_WORDS[kind]}`;
  };

  const upload = async (item: AttachmentItem) => {
    if (!adapter?.uploadAttachment || !item.source) return;

    update(item.key, { state: 'uploading', reason: undefined });

    try {
      const uploaded = await adapter.uploadAttachment(item.source);

      if (removed.current.has(item.key)) return;

      const reference: FileReference = {
        id: uploaded.id,
        filename: item.name,
        mediaType: uploaded.mediaType,
        ...(item.origin ? { origin: item.origin } : {}),
      };

      const text = uploaded.text ?? item.text;
      const hasText = Boolean(text?.trim());

      update(item.key, {
        state: item.kind === 'text' && hasText ? 'text' : 'ready',
        text: hasText ? text : undefined,
        attachment: reference,
      });

      setStatus(attachedMessage(item));
    } catch (error) {
      if (removed.current.has(item.key)) return;

      const code = adapterErrorCode(error);

      if (code === 'file-unreadable') {
        update(item.key, { state: 'refused', reason: UNREADABLE });
        setStatus(refusalMessage({ ...item, reason: UNREADABLE }));

        return;
      }

      if (code === 'file-too-large') {
        update(item.key, { state: 'too-large' });
        setStatus(`Too large to upload: ${item.name}`);

        return;
      }

      update(item.key, { state: 'failed', reason: uploadErrorReason(error) });
      setStatus(`Upload failed: ${item.name}`);
    }
  };

  const describe = async (file: File): Promise<AttachmentDraft> => {
    if (officeKind({ mediaType: file.type, filename: file.name })) {
      return { name: file.name, kind: 'text', state: 'uploading', source: file };
    }

    const kind = await attachmentKind(file);
    const draft = { name: file.name, size: file.size, kind };
    const blocked = isUploadBlocked(file);

    if (kind === 'binary' || (blocked && kind !== 'text')) {
      return { ...draft, state: 'refused' };
    }

    if (isMediaKind(kind) && modelInputs && !modelInputs.includes(kind)) {
      return {
        ...draft,
        state: 'refused',
        reason: `${modelName ?? 'This model'} can't read ${MEDIA_WORDS[kind]}.`,
      };
    }

    if (kind !== 'text') {
      return {
        ...draft,
        state: 'uploading',
        source: file,
        preview: kind === 'image' ? URL.createObjectURL(file) : undefined,
      };
    }

    const text = await file.text();
    const source = blocked ? new File([text], `${file.name}.txt`, { type: 'text/plain' }) : file;

    return { ...draft, state: 'uploading', text, source };
  };

  const classify = (file: File) =>
    describe(file).catch((): AttachmentDraft => ({
      name: file.name,
      size: file.size,
      kind: 'binary',
      state: 'failed',
      reason: UNREADABLE,
    }));

  const announcement = (draft: AttachmentDraft) => {
    if (draft.state === 'failed') return `Upload failed: ${draft.name}`;

    return draft.state === 'refused' ? refusalMessage(draft) : undefined;
  };

  const insert = (drafts: AttachmentDraft[]) => {
    const added = drafts.map((draft) => ({ ...draft, key: nextKey.current++ }));

    setItems((current) => [...current, ...added]);

    const messages = added.flatMap((item) => announcement(item) ?? []);

    if (messages.length) setStatus(messages.join('. '));

    for (const item of added) {
      if (item.state === 'uploading') void upload(item);
    }
  };

  const add = async (files: File[]) => {
    if (!storage || !files.length) return;

    setClassifying((count) => count + 1);

    const drafts = await Promise.all(files.map(classify));

    setClassifying((count) => count - 1);
    insert(drafts);
  };

  const addReference = (reference: FileReference, preview?: string) => {
    const draft: AttachmentDraft = {
      name: reference.filename,
      kind: reference.mediaType.startsWith('image/') ? 'image' : 'binary',
      state: 'ready',
      attachment: reference,
      ...(preview ? { preview } : {}),
    };

    insert([draft]);
    setStatus(attachedMessage(draft));
  };

  const addPaste = (text: string) => {
    const filename = `pasted-${Date.now()}.txt`;
    const source = new File([text], filename, { type: 'text/plain' });

    const draft: AttachmentDraft = {
      name: PASTE_NAME,
      size: source.size,
      kind: 'text',
      origin: 'paste',
      text,
      state: storage ? 'uploading' : 'text',
      source,
      attachment: storage ? undefined : { type: 'paste', text, filename },
    };

    insert([draft]);

    if (!storage) setStatus(attachedMessage(draft));
  };

  const discard = (keys: number[]) => {
    const gone = new Set(keys);

    for (const key of keys) removed.current.add(key);

    for (const item of all) {
      if (gone.has(item.key) && item.preview?.startsWith('blob:')) {
        URL.revokeObjectURL(item.preview);
      }
    }

    setItems((current) => current.filter((item) => !gone.has(item.key)));
  };

  const setHeld = (keys: number[], held: boolean) => {
    const marked = new Set(keys);

    setItems((current) => current.map((item) => (marked.has(item.key) ? { ...item, held } : item)));
  };

  const remove = (key: number) => {
    const item = items.find((entry) => entry.key === key);

    discard([key]);

    if (item) setStatus(`${item.name} removed`);
  };

  const retry = (key: number) => {
    const item = items.find((entry) => entry.key === key);

    if (item?.state === 'failed') void upload(item);
  };

  return {
    add,
    addPaste,
    addReference,
    clear: discard,
    hold: (keys: number[]) => setHeld(keys, true),
    items,
    release: (keys: number[]) => setHeld(keys, false),
    remove,
    retry,
    sendableKeys: items.flatMap((item) => (item.attachment ? [item.key] : [])),
    status,
    storage,
    toSend: items.flatMap((item) => (item.attachment ? [item.attachment] : [])),
    uploading: classifying > 0 || items.some((item) => item.state === 'uploading'),
  };
}

export function AttachmentList({
  items,
  onFocusComposer,
  remove,
  retry,
  status,
}: {
  items: AttachmentItem[];
  onFocusComposer?: () => void;
  remove: (key: number) => void;
  retry: (key: number) => void;
  status: string;
}) {
  const panel = useSidePanel();
  const listRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<{ key: number | null } | null>(null);

  useLayoutEffect(() => {
    const pending = focusNext.current;

    if (!pending) return;

    focusNext.current = null;

    if (pending.key !== null) {
      const target = listRef.current?.querySelector<HTMLButtonElement>(
        `[data-attachment-key="${pending.key}"] .fb-attachment-card__remove`,
      );

      if (target) {
        target.focus();

        return;
      }
    }

    onFocusComposer?.();
  }, [items, onFocusComposer]);

  const handleRemove = (key: number, index: number) => {
    const card = listRef.current?.querySelector(`[data-attachment-key="${key}"]`);
    const active = document.activeElement;
    const shouldMoveFocus = Boolean(
      (card && active && card.contains(active)) || !active || active === document.body,
    );

    if (shouldMoveFocus) {
      focusNext.current = { key: items[index + 1]?.key ?? items[index - 1]?.key ?? null };
    }

    remove(key);
  };

  const opener = (item: AttachmentItem) => {
    const blob =
      item.source ??
      (item.text === undefined ? undefined : new Blob([item.text], { type: 'text/plain' }));

    if (!panel || !blob || item.state === 'uploading') return undefined;

    return () => panel.open(localFileEntry({ blob, name: item.name }, `composer-${item.key}`));
  };

  return (
    <>
      <div role="status" className="fb-attachments__status">
        {status}
      </div>
      {items.length > 0 && (
        <div className="fb-attachments__previews">
          <div
            ref={listRef}
            role="list"
            aria-label="Attachments"
            className="fb-attachments__scroll"
          >
            {items.map((item, index) => (
              <div
                key={item.key}
                role="listitem"
                data-attachment-key={item.key}
                className="fb-attachments__card"
              >
                <AttachmentCard
                  name={item.name}
                  state={item.state}
                  typeLabel={item.preview ? undefined : cardLabel(item)}
                  preview={item.preview ? <img src={item.preview} alt={item.name} /> : undefined}
                  text={item.text}
                  size={item.size}
                  reason={item.reason}
                  onOpen={opener(item)}
                  onRemove={() => handleRemove(item.key, index)}
                  onRetry={
                    item.state === 'failed' && item.source ? () => retry(item.key) : undefined
                  }
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
