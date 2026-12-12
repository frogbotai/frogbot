import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import {
  type ChatContextPart,
  ContextChips,
  contextPartKey,
} from '../../../../packages/ui/src/chat/context-chips';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';

const noop = () => {};

const adapter = {
  loadManifest: () => Promise.resolve({ defaultAgent: 'build', agents: [], transcribe: true }),
  transcribe: () => new Promise(() => undefined),
  uploadAttachment: () => new Promise(() => undefined),
} as never;

const openDoc: ChatContextPart = {
  type: 'data-panel-context',
  data: { label: 'Q3 launch plan.docx', id: 'doc-1' },
};

const cases: { name: string; title: string; parts: ChatContextPart[] }[] = [
  { name: 'open-doc', title: 'Open doc, nothing selected', parts: [openDoc] },
  {
    name: 'open-doc-selection',
    title: 'Open doc with a selection',
    parts: [
      { ...openDoc, data: { ...openDoc.data, selection: 'Ship the beta to ten design partners' } },
    ],
  },
  {
    name: 'custom',
    title: 'Custom context and a long quote',
    parts: [
      openDoc,
      { type: 'data-crm-record', data: { label: 'Acme Corp', id: 42 } },
      {
        type: 'data-crm-note',
        data: {
          label: 'Call notes',
          selection: 'They want SSO before the pilot and a security review by the end of the month',
        },
      },
    ],
  },
];

const theme = document.documentElement.dataset.galleryTheme ?? 'light';

function Case({ name, title, parts }: (typeof cases)[number]) {
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());

  return (
    <section data-case={name}>
      <h2 style={{ color: 'var(--color-text-secondary)', fontSize: 12, margin: '0 0 8px' }}>
        {title}
      </h2>
      <Composer
        adapter={adapter}
        afterAddMenu={
          <ContextChips
            onRemove={(part) => setRemoved((current) => new Set(current).add(contextPartKey(part)))}
            parts={parts.filter((part) => !removed.has(contextPartKey(part)))}
          />
        }
        onSubmit={noop}
        stopContent="Stop"
        submitContent="Send"
      />
    </section>
  );
}

createRoot(document.getElementById('root')!).render(
  <ChatProvider adapter={adapter}>
    <div
      className="fb-theme"
      data-fb-ui=""
      data-theme={theme}
      id="g"
      style={{
        background: 'var(--color-bg)',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 24,
        maxWidth: 720,
        padding: 24,
      }}
    >
      {cases.map((props) => (
        <Case key={props.name} {...props} />
      ))}
    </div>
  </ChatProvider>,
);
