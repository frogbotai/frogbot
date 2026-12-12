import { createRoot } from 'react-dom/client';

import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { useComposer } from '../../../../packages/ui/src/chat/composer/controls';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';

const noop = () => {};

const adapter = {
  loadManifest: () => Promise.resolve({ defaultAgent: 'build', agents: [] }),
} as never;

function Snippet() {
  const { insertText } = useComposer();

  return (
    <button type="button" onClick={() => insertText('{name}')}>
      Snippet
    </button>
  );
}

createRoot(document.getElementById('root')!).render(
  <ChatProvider adapter={adapter}>
    <div id="g" style={{ padding: 16 }}>
      <Composer
        aria-label="Message"
        adapter={adapter}
        onSubmit={noop}
        submitContent="Send"
        stopContent="Stop"
        afterAddMenu={<Snippet />}
      />
    </div>
  </ChatProvider>,
);
