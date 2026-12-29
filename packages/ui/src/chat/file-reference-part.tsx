'use client';

import type { FileUIPart } from 'ai';
import { useEffect, useState } from 'react';

import { useSidePanel } from '../components/side-panel-host.js';
import type { ChatPlatformAdapter } from './adapter.js';
import { AttachmentCard, isLargeFile, LargeFileHint } from './attachment-card.js';
import { HEAD_BYTES, kindFrom, typeLabel } from './attachment-kind.js';
import { FilePart } from './file-part.js';
import { fileEntry } from './panel/entries.js';
import { useChatProvider } from './provider.js';

type FileReferencePartProps = {
  id: string | number;
  filename?: string;
  origin?: 'paste';
  role?: 'user' | 'assistant' | 'system';
};

type LoadedAttachment = { size?: number } & (
  | { kind: 'text'; filename: string; mediaType: string; text: string }
  | { kind: 'file'; part: Omit<FileUIPart, 'url'> & { url?: string } }
);

function AttachmentStatus({ filename, loading }: { filename?: string; loading: boolean }) {
  return (
    <AttachmentCard name={filename || 'Attachment'} state={loading ? 'loading' : 'unavailable'} />
  );
}

export function FileReferencePart(props: FileReferencePartProps) {
  const provider = useChatProvider();

  if (
    !provider?.manifest ||
    provider.error ||
    provider.loading ||
    !provider.adapter.readAttachment
  ) {
    return <AttachmentStatus filename={props.filename} loading={Boolean(provider?.loading)} />;
  }

  return <FileReferencePartInner key={String(props.id)} {...props} adapter={provider.adapter} />;
}

function FileReferencePartInner({
  id,
  filename,
  origin,
  role,
  adapter,
}: FileReferencePartProps & { adapter: ChatPlatformAdapter }) {
  const panel = useSidePanel();
  const opens = Boolean(panel);
  const [state, setState] = useState<{
    adapter: ChatPlatformAdapter;
    attachment?: LoadedAttachment;
    error?: boolean;
  }>({ adapter });

  useEffect(() => {
    const controller = new AbortController();
    let objectURL: string | undefined;

    setState({ adapter });

    const load = async () => {
      const { signal } = controller;
      let stored = await adapter.readAttachment?.(id, { signal });

      const needsBytes = !opens || stored?.mediaType.startsWith('image/');

      if (stored && needsBytes && !('text' in stored) && !('blob' in stored)) {
        stored = await adapter.readAttachment?.(id, { as: 'blob', signal });
      }

      if (controller.signal.aborted) return;

      if (!stored) throw new Error('Attachment unavailable');

      const { filename: storedName, filesize: size, mediaType } = stored;

      if ('text' in stored) {
        setState({
          adapter,
          attachment: { kind: 'text', filename: storedName, mediaType, size, text: stored.text },
        });

        return;
      }

      if (!('blob' in stored)) {
        if (needsBytes) throw new Error('Attachment unavailable');

        setState({
          adapter,
          attachment: {
            kind: 'file',
            size,
            part: { type: 'file', filename: storedName, mediaType },
          },
        });

        return;
      }

      const { blob } = stored;
      const head = new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer());
      const kind = kindFrom({ mediaType, filename: storedName, head });

      if (kind === 'text') {
        const text = await blob.text();

        if (controller.signal.aborted) return;

        setState({
          adapter,
          attachment: { kind: 'text', filename: storedName, mediaType, size, text },
        });

        return;
      }

      if (controller.signal.aborted) return;

      objectURL = URL.createObjectURL(blob);

      setState({
        adapter,
        attachment: {
          kind: 'file',
          size,
          part: { type: 'file', filename: storedName, mediaType, url: objectURL },
        },
      });
    };

    void load().catch(() => {
      if (!controller.signal.aborted) setState({ adapter, error: true });
    });

    return () => {
      controller.abort();

      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [adapter, id, opens]);

  const attachment = state.adapter === adapter ? state.attachment : undefined;
  const open = (name: string) => (panel ? () => panel.open(fileEntry({ id, name })) : undefined);

  if (attachment?.kind === 'text') {
    const name = filename || attachment.filename;
    const hasText = Boolean(attachment.text.trim());

    return (
      <AttachmentCard
        name={name}
        state={hasText ? 'text' : 'ready'}
        typeLabel={typeLabel({ filename: name, mediaType: attachment.mediaType, origin })}
        text={hasText ? attachment.text : undefined}
        size={attachment.size}
        onOpen={open(name)}
      />
    );
  }

  if (attachment?.kind === 'file') {
    const part = { ...attachment.part, filename: filename || attachment.part.filename };
    const onOpen = open(part.filename ?? 'Attachment');

    if (!part.mediaType.startsWith('image/') && role === 'user') {
      return <FilePart variant="tile" size={attachment.size} onOpen={onOpen} part={part} />;
    }

    if (!isLargeFile(attachment.size)) return <FilePart onOpen={onOpen} part={part} />;

    return (
      <div className="fb-file-reference">
        <FilePart onOpen={onOpen} part={part} />
        <LargeFileHint size={attachment.size} />
      </div>
    );
  }

  return (
    <AttachmentStatus filename={filename} loading={state.adapter !== adapter || !state.error} />
  );
}
