import { createRoot } from 'react-dom/client';

import type {
  ChatPlatformAdapter,
  StoredAttachment,
} from '../../../../packages/ui/src/chat/adapter';
import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { isFlagPart, renderFlagPart } from '../../../../packages/ui/src/chat/flag-parts';
import { Message } from '../../../../packages/ui/src/chat/message';
import { MessageParts } from '../../../../packages/ui/src/chat/message-parts';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { SidePanelProvider } from '../../../../packages/ui/src/components/side-panel-host';

declare global {
  interface Window {
    __attachmentSample?: {
      csv: string;
      image: string;
      name: string;
      paste: string;
      pdf: string;
    };
  }
}

const pdfName = 'Regional sales forecast and assumptions – Q3 2026.pdf';
const csvText = 'Region,Q2,Q3\nNorth,120,158\nSouth,98,106\nEast,143,169\nWest,110,132';
const pasteText =
  'Review notes\nCheck the Q3 forecast against the latest regional figures. Confirm the timing of the North rollout.\n'.repeat(
    8,
  );

function chartDataUrl() {
  const canvas = document.createElement('canvas');

  canvas.width = 720;
  canvas.height = 400;

  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14304a';
  ctx.fillRect(0, 0, 720, 400);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 32px sans-serif';
  ctx.fillText('Regional sales · Q3 forecast', 36, 54);
  ctx.font = '23px sans-serif';
  ctx.fillStyle = '#b7ccde';
  ctx.fillText('USD thousands', 36, 90);

  ['North', 'South', 'East', 'West'].forEach((region, index) => {
    const x = 66 + 160 * index;
    const value = [158, 106, 169, 132][index];

    ctx.fillStyle = index === 0 ? '#62e2b0' : '#84baf5';
    ctx.fillRect(x, 330 - value, 106, value);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(String(value), x + 53, 318 - value);
    ctx.fillText(region, x + 53, 366);
  });

  return canvas.toDataURL('image/png');
}

const imageUrl = chartDataUrl();
const imageName = 'forecast.png';

window.__attachmentSample = {
  csv: csvText,
  image: imageUrl,
  name: imageName,
  paste: pasteText,
  pdf: pdfName,
};

async function dataUrlToBlob(url: string) {
  return (await fetch(url)).blob();
}

const adapter = {
  loadManifest: () =>
    Promise.resolve({
      agents: [],
      defaultAgent: 'build',
      transcribe: false,
    }),
  uploadAttachment: (file: File) =>
    Promise.resolve({
      id: file.name,
      mediaType: file.type || 'application/octet-stream',
    }),
  readAttachment: async (id: string | number): Promise<StoredAttachment> => {
    if (id === 'img-1') {
      return {
        blob: await dataUrlToBlob(imageUrl),
        filename: imageName,
        mediaType: 'image/png',
      };
    }

    if (id === 'pdf-1') {
      return {
        blob: new Blob(['%PDF-1.7'], { type: 'application/pdf' }),
        filename: pdfName,
        mediaType: 'application/pdf',
      };
    }

    if (id === 'csv-1') {
      return {
        filename: 'sales.csv',
        mediaType: 'text/csv',
        text: csvText,
      };
    }

    if (id === 'loading-1') {
      return new Promise(() => undefined);
    }

    throw new Error('Attachment unavailable');
  },
} as unknown as ChatPlatformAdapter;

const theme = document.documentElement.dataset.galleryTheme ?? 'light';
const noop = () => undefined;

function Fixture() {
  return (
    <SidePanelProvider param={false}>
      <ChatProvider adapter={adapter}>
        <div
          id="g"
          data-fb-ui=""
          data-theme={theme}
          className="fb-theme"
          style={{
            background: 'var(--color-bg)',
            color: 'var(--color-text)',
            maxWidth: 760,
            margin: '0 auto',
            padding: 16,
          }}
        >
          <section data-section="sent-hybrid" style={{ paddingBottom: 16 }}>
            <Message role="user">
              <MessageParts
                id="sent-hybrid"
                role="user"
                dataRenderer={(part) => (isFlagPart(part) ? renderFlagPart : undefined)}
                parts={[
                  {
                    type: 'file-reference',
                    id: 'pdf-1',
                    filename: pdfName,
                    mediaType: 'application/pdf',
                  } as never,
                  {
                    type: 'file-reference',
                    id: 'img-1',
                    filename: imageName,
                    mediaType: 'image/png',
                  } as never,
                  {
                    type: 'file-reference',
                    id: 'csv-1',
                    filename: 'sales.csv',
                    mediaType: 'text/csv',
                  } as never,
                  {
                    type: 'data-paste',
                    data: { text: pasteText, filename: 'pasted-notes.txt' },
                  } as never,
                  {
                    type: 'text',
                    text: 'Which region grew the most since Q2?',
                  },
                ]}
              />
            </Message>
          </section>

          <section data-section="sent-states" style={{ paddingBottom: 16 }}>
            <Message role="user">
              <MessageParts
                id="sent-states"
                role="user"
                parts={[
                  {
                    type: 'file-reference',
                    id: 'loading-1',
                    filename: 'q3-slides.pdf',
                    mediaType: 'application/pdf',
                  } as never,
                  {
                    type: 'file-reference',
                    id: 'missing-1',
                    filename: 'archived-notes.md',
                    mediaType: 'text/markdown',
                  } as never,
                  {
                    type: 'file',
                    filename: 'raw-spec.pdf',
                    mediaType: 'application/pdf',
                    url: '#raw-spec',
                  },
                ]}
              />
            </Message>
          </section>

          <section data-section="composer" style={{ paddingTop: 12 }}>
            <Composer
              adapter={adapter}
              onSubmit={noop}
              placeholder="Ask a question"
              stopContent="Stop"
              submitContent="Send"
            />
          </section>
        </div>
      </ChatProvider>
    </SidePanelProvider>
  );
}

createRoot(document.getElementById('root')!).render(<Fixture />);
