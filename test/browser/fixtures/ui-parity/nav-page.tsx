import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import {
  NavAdapterProvider,
  NavItem,
  type NavLinkProps,
  NavSection,
  NavShell,
  useNavAdapter,
} from '../../../../packages/ui/src/index';
import { ThemeProvider } from '../../../../packages/ui/src/theme/provider';

const saved = new Map<string, unknown>();

const preferences = {
  get: (key: string) => Promise.resolve(saved.get(key) as never),
  set: (key: string, value: unknown) => {
    saved.set(key, value);
    document.getElementById('saved')!.textContent = JSON.stringify([...saved]);
  },
};

function PageLink({ children, href, ...props }: NavLinkProps) {
  const { navigate } = useNavAdapter();

  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}

function Page() {
  const [path, setPath] = useState('/chat');
  const overflow = document.documentElement.dataset.navOverflow === 'true';

  const navItems = overflow
    ? [
        {
          label: 'Search workspace documents and conversations',
          path: '/search',
          icon: 'search' as const,
        },
        { label: 'Chat', path: '/chat', icon: 'bubble-chat' as const },
        {
          label: 'Authentication and API provider configurations',
          path: '/providers',
          icon: 'key-round' as const,
        },
      ]
    : [
        { label: 'Chat', path: '/chat', icon: 'bubble-chat' as const },
        { label: 'Providers', path: '/providers', icon: 'key-round' as const },
      ];

  const sections = overflow ? (
    <NavSection id="collections" title="Workspace collections with a long section heading">
      {Array.from({ length: 12 }, (_, index) => (
        <NavItem
          active={path === `/items/${index + 1}`}
          className="fb-slide-right-1"
          key={index}
          label={`Collection item ${index + 1} with a very long navigation label`}
          path={`/items/${index + 1}`}
        />
      ))}
    </NavSection>
  ) : (
    <NavSection id="recents" title="Recents">
      <NavItem active={path === '/chat/1'} label="Tree frogs" path="/chat/1" />
      <NavItem active={path === '/chat/2'} label="Pond survey" path="/chat/2" />
    </NavSection>
  );

  return (
    <NavAdapterProvider
      Link={PageLink}
      navigate={setPath}
      pathname={path}
      preferences={preferences}
    >
      <div id="g" style={{ display: 'flex', minHeight: '100vh' }}>
        <NavShell
          accountName="Ada Lovelace"
          accountPath="/account"
          homePath="/chat"
          navItems={navItems}
          sections={sections}
          settingsPath="/settings"
        />
        <main style={{ flex: 1 }}>
          <p id="path">{path}</p>
          <p id="saved" />
          <button type="button">After the nav</button>
        </main>
      </div>
    </NavAdapterProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider mode={document.documentElement.dataset.galleryTheme === 'dark' ? 'dark' : 'light'}>
    <Page />
  </ThemeProvider>,
);
