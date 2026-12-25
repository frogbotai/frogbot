import { createRoot } from 'react-dom/client';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { ThemeProvider } from '../../../../packages/ui/src/theme/provider';

type Say = (text: string, final?: boolean) => void;

type Fail = (message: string) => void;

declare global {
  interface Window {
    errors: string[];
    fail: Fail;
    say: Say;
  }
}

const script: { fail: Fail; say: Say } = { fail: () => undefined, say: () => undefined };

window.say = (text, final) => script.say(text, final);
window.fail = (message) => script.fail(message);
window.errors = [];

Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: {
    getUserMedia: () => {
      const context = new AudioContext();
      const tone = context.createOscillator();
      const voice = context.createGain();
      const syllables = context.createOscillator();
      const depth = context.createGain();
      const output = context.createMediaStreamDestination();

      voice.gain.value = 0.25;
      depth.gain.value = 0.25;
      syllables.frequency.value = 3.2;
      syllables.connect(depth).connect(voice.gain);
      tone.connect(voice).connect(output);
      tone.start();
      syllables.start();

      return Promise.resolve(output.stream);
    },
  },
});

const dictate: ChatPlatformAdapter['dictate'] = ({ onText, signal }) =>
  new Promise<void>((resolve, reject) => {
    script.say = (text, final = false) => onText({ text, final });
    script.fail = (message) => reject(new Error(message));
    signal.addEventListener('abort', () => resolve());
  });

const unused = () => Promise.reject(new Error('not used'));

const adapter: ChatPlatformAdapter = {
  loadManifest: () =>
    Promise.resolve({ defaultAgent: 'build', agents: [], transcribe: true, dictate: true }),
  createTransport: () => {
    throw new Error('not used');
  },
  listChats: unused,
  getChat: unused,
  loadMessages: unused,
  transcribe: () => new Promise<string>(() => undefined),
  dictate,
};

const noop = () => {};

createRoot(document.getElementById('root')!).render(
  <ThemeProvider mode={document.documentElement.dataset.galleryTheme === 'dark' ? 'dark' : 'light'}>
    <ChatProvider adapter={adapter}>
      <div id="g" style={{ padding: 16, background: 'var(--color-bg)', minHeight: '100vh' }}>
        <Composer
          adapter={adapter}
          defaultValue="Draft the launch note."
          onError={(error, source) => window.errors.push(`${source}: ${error.message}`)}
          onSubmit={noop}
          placeholder="Message"
          submitContent="Send"
          stopContent="Stop"
        />
      </div>
    </ChatProvider>
  </ThemeProvider>,
);
