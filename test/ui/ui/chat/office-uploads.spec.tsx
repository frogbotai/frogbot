import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strToU8, zipSync } from 'fflate';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChatPlatformAdapter,
  StoredAttachment,
} from '../../../../packages/ui/src/chat/adapter';
import { AttachmentList } from '../../../../packages/ui/src/chat/attachments';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function docx(): Uint8Array<ArrayBuffer> {
  const files = {
    '[Content_Types].xml': `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Q3 Report</w:t></w:r></w:p><w:p><w:r><w:t>Revenue grew.</w:t></w:r></w:p></w:body></w:document>`,
  };

  return new Uint8Array(
    zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))),
  );
}

const bytes = docx();

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function adapterWith(read: ChatPlatformAdapter['readAttachment']) {
  return {
    loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'support', transcribe: false }),
    readAttachment: read,
  } as unknown as ChatPlatformAdapter;
}

function renderChat(adapter: ChatPlatformAdapter, children?: ReactNode) {
  return render(
    <ChatProvider adapter={adapter}>
      <ChatShell panel={<ChatPanel />}>
        <Capture />
        {children}
      </ChatShell>
    </ChatProvider>,
  );
}

function chatPanel() {
  return screen.getByRole('complementary', { name: 'Chat panel' });
}

describe('Office files a person attached, in the chat panel', () => {
  const made: Blob[] = [];
  const clicked: { download: string; href: string }[] = [];

  beforeEach(() => {
    made.length = 0;
    clicked.length = 0;

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      made.push(blob as Blob);

      return `blob:made-${made.length}`;
    });

    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({ download: this.download, href: this.getAttribute('href') ?? '' });
    });

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks for the stored bytes, shows the Word viewer, and downloads the real file', async () => {
    const user = userEvent.setup();
    const read = vi.fn((_id: unknown, options: { as?: 'blob' }): Promise<StoredAttachment> =>
      Promise.resolve(
        options.as === 'blob'
          ? { blob: new Blob([bytes], { type: DOCX }), filename: 'report.docx', mediaType: DOCX }
          : { filename: 'report.docx', mediaType: DOCX, text: '# Q3 Report\n\nRevenue grew.' },
      ),
    );

    renderChat(adapterWith(read));
    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'asset:7', kind: 'file', label: 'report.docx' }));

    expect(
      await within(chatPanel()).findByRole('heading', { name: 'Q3 Report' }, { timeout: 5000 }),
    ).toBeTruthy();
    expect(read).toHaveBeenCalledWith('7', expect.objectContaining({ as: 'blob' }));

    await user.click(within(chatPanel()).getByRole('button', { name: 'More options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Download' }));

    const saved = clicked.at(-1);
    const blob = made[Number(saved?.href.replace('blob:made-', '')) - 1];
    const head = new Uint8Array(await blob.arrayBuffer());

    expect(saved?.download).toBe('report.docx');
    expect(head).toEqual(bytes);
    expect([head[0], head[1]]).toEqual([0x50, 0x4b]);
  });

  it("names an adapter's text-only Office file .txt, so its text is never saved as Office", async () => {
    const read = vi.fn((): Promise<StoredAttachment> =>
      Promise.resolve({ filename: 'report.docx', mediaType: DOCX, text: 'Plain words' }),
    );

    renderChat(adapterWith(read));
    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'asset:8', kind: 'file', label: 'report.docx' }));

    expect(await within(chatPanel()).findByText('Plain words')).toBeTruthy();
    expect(within(chatPanel()).getByText('report.txt')).toBeTruthy();
  });

  it('opens a composer card on the picked file, not the text the upload returned', async () => {
    const user = userEvent.setup();
    const source = new File([bytes], 'report.docx', { type: DOCX });

    renderChat(
      adapterWith(() => Promise.reject(new Error('not read'))),
      <AttachmentList
        items={[
          {
            key: 1,
            kind: 'text',
            name: 'report.docx',
            source,
            state: 'text',
            text: '# Q3 Report',
          },
        ]}
        remove={() => undefined}
        retry={() => undefined}
        status=""
      />,
    );

    await user.click(await screen.findByRole('button', { name: 'Open report.docx' }));

    await waitFor(() =>
      expect(within(chatPanel()).getByRole('heading', { name: 'Q3 Report' })).toBeTruthy(),
    );

    expect(within(chatPanel()).queryByText('# Q3 Report')).toBeNull();
  });
});
