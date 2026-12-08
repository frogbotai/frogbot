import { BubbleChatIcon, FolderIcon, KeyRoundIcon } from '@frogbotai/ui/icons';
import { render, screen } from '@testing-library/react';
import type { ServerProps } from 'payload';
import { isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CollectionsSection } from '../../../../../../packages/ui/src/admin/elements/Nav/CollectionsSection';

const renderServerComponent = vi.hoisted(() =>
  vi.fn((_args: { Component: unknown }) => <svg data-testid="custom-icon" />),
);

vi.mock('@payloadcms/ui/elements/RenderServerComponent', () => ({
  RenderServerComponent: renderServerComponent,
}));

vi.mock('../../../../../../packages/ui/src/admin/elements/Nav/CollectionGroup.client', () => ({
  CollectionGroup: ({
    children,
    defaultCollapsed,
    id,
    paths,
    title,
  }: React.PropsWithChildren<{
    defaultCollapsed?: boolean;
    id: string;
    paths: string[];
    title: string;
  }>) => (
    <section
      aria-label={title}
      data-default-collapsed={defaultCollapsed ? 'true' : 'false'}
      data-id={id}
      data-paths={paths.join(',')}
    >
      {children}
    </section>
  ),
}));

vi.mock('../../../../../../packages/ui/src/nav/NavSection', () => ({
  NavSection: ({ children, id, title }: React.PropsWithChildren<{ id: string; title: string }>) => (
    <section aria-label={title} data-id={id}>
      {children}
    </section>
  ),
}));

vi.mock('../../../../../../packages/ui/src/nav/NavItem', () => ({
  NavItem: ({ icon, label, path }: { icon: ReactNode; label: string; path: string }) => (
    <a data-element={isValidElement(icon) ? 'element' : 'other'} href={path}>
      <span data-testid={`icon-${label}`}>{icon}</span>
      {label}
    </a>
  ),
}));

const i18n = {
  t: (key: string) =>
    ({ 'general:collections': 'Collections', 'general:globals': 'Globals' })[key] ?? key,
} as ServerProps['i18n'];

const iconMarkup = (Icon: typeof FolderIcon) =>
  renderToStaticMarkup(<Icon className="fb-nav-item__icon-svg" size={20} />);

function props(): ServerProps {
  return {
    i18n,
    payload: {
      config: {
        collections: [
          {
            admin: { group: 'Content', icon: './CustomIcon#CustomIcon' },
            labels: { plural: 'Posts' },
            slug: 'posts',
          },
          {
            admin: { group: 'Content', icon: 'bubble-chat' },
            labels: { plural: 'Chats' },
            slug: 'chats',
          },
          { admin: { group: 'Content' }, labels: { plural: 'Pages' }, slug: 'pages' },
          { admin: { group: 'Content' }, labels: { plural: 'Drafts' }, slug: 'drafts' },
          { admin: { group: false }, labels: { plural: 'Hidden' }, slug: 'hidden' },
          { admin: {}, labels: { plural: 'Files' }, slug: 'files' },
          { admin: { icon: 'key-round' }, labels: { plural: 'API Keys' }, slug: 'api-keys' },
          { admin: { group: 'Content' }, labels: { plural: 'Secret' }, slug: 'secret' },
          {
            admin: {},
            custom: { frogbot: { internal: true } },
            labels: { plural: 'Audit Logs' },
            slug: 'audit-logs',
          },
        ],
        globals: [],
        routes: { admin: '/admin' },
      },
      importMap: {},
    },
    permissions: {
      collections: {
        'api-keys': { read: true },
        'audit-logs': { read: true },
        chats: { read: true },
        drafts: { read: false },
        files: { read: true },
        hidden: { read: true },
        pages: { read: true },
        posts: { read: true },
        secret: { read: true },
      },
      globals: {},
    },
    visibleEntities: {
      collections: [
        'posts',
        'chats',
        'pages',
        'drafts',
        'hidden',
        'files',
        'api-keys',
        'audit-logs',
      ],
      globals: [],
    },
  } as unknown as ServerProps;
}

describe('CollectionsSection', () => {
  beforeEach(() => {
    renderServerComponent.mockClear();
  });

  it('renders grouped, visible entities with read access', () => {
    render(<CollectionsSection {...props()} />);

    expect(screen.getByRole('region', { name: 'Collections' })).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Content' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Posts' }).getAttribute('href')).toBe(
      '/admin/collections/posts',
    );
    expect(screen.queryByText('Drafts')).toBeNull();
    expect(screen.queryByText('Hidden')).toBeNull();
    expect(screen.queryByText('Secret')).toBeNull();
  });

  it('lists ungrouped entities first, then each named group as a foldable section', () => {
    render(<CollectionsSection {...props()} />);

    const collections = screen.getByRole('region', { name: 'Collections' });
    const content = screen.getByRole('region', { name: 'Content' });
    const system = screen.getByRole('region', { name: 'System' });
    const files = screen.getByRole('link', { name: 'Files' });

    expect(files.closest('section')).toBe(collections);
    expect(collections.dataset.id).toBe('collections');
    expect(collections.dataset.paths).toBeUndefined();
    expect(files.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(content.dataset.id).toBe('collections-content');
    expect(content.dataset.paths).toBe(
      '/admin/collections/posts,/admin/collections/chats,/admin/collections/pages',
    );
    expect(system.dataset.id).toBe('collections-system');
    expect(content.compareDocumentPosition(system) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('folds System by default, and admin.nav.collapsedGroups replaces that list', () => {
    const { rerender } = render(<CollectionsSection {...props()} />);

    expect(screen.getByRole('region', { name: 'System' }).dataset.defaultCollapsed).toBe('true');
    expect(screen.getByRole('region', { name: 'Content' }).dataset.defaultCollapsed).toBe('false');

    const configured = props();

    Object.assign(configured.payload.config, { admin: { nav: { collapsedGroups: ['Content'] } } });

    rerender(<CollectionsSection {...configured} />);

    expect(screen.getByRole('region', { name: 'System' }).dataset.defaultCollapsed).toBe('false');
    expect(screen.getByRole('region', { name: 'Content' }).dataset.defaultCollapsed).toBe('true');
  });

  it('renders a built-in icon name from the icon registry', () => {
    render(<CollectionsSection {...props()} />);

    expect(screen.getByRole('link', { name: 'Chats' }).dataset.element).toBe('element');
    expect(screen.getByTestId('icon-Chats').innerHTML).toBe(iconMarkup(BubbleChatIcon));
    expect(renderServerComponent).not.toHaveBeenCalledWith(
      expect.objectContaining({ Component: 'bubble-chat' }),
    );
  });

  it('renders the key-round icon for a collection configured with it', () => {
    render(<CollectionsSection {...props()} />);

    expect(screen.getByTestId('icon-API Keys').innerHTML).toBe(iconMarkup(KeyRoundIcon));
  });

  it('renders a component path icon through the server component renderer', () => {
    render(<CollectionsSection {...props()} />);

    expect(renderServerComponent).toHaveBeenCalledTimes(1);
    expect(renderServerComponent).toHaveBeenCalledWith(
      expect.objectContaining({
        clientProps: { className: 'fb-nav-item__icon-svg', size: 20 },
        Component: './CustomIcon#CustomIcon',
      }),
    );
    expect(screen.getByRole('link', { name: 'Posts' }).dataset.element).toBe('element');
    expect(screen.getByTestId('icon-Posts').querySelector('[data-testid="custom-icon"]')).not.toBe(
      null,
    );
  });

  it('renders a folder icon element when no icon is configured', () => {
    render(<CollectionsSection {...props()} />);

    expect(screen.getByRole('link', { name: 'Pages' }).dataset.element).toBe('element');
    expect(screen.getByTestId('icon-Pages').innerHTML).toBe(iconMarkup(FolderIcon));
  });

  it('renders nothing without the collection model inputs', () => {
    const { container } = render(<CollectionsSection {...props()} visibleEntities={undefined} />);

    expect(container.innerHTML).toBe('');
  });

  it('builds a group id from its untranslated name, so it holds across languages', () => {
    const base = props();

    Object.assign(base.payload.config.collections[0]!, {
      admin: { group: { de: 'Berichte', en: 'Reports' } },
    });

    render(<CollectionsSection {...base} i18n={{ ...i18n, language: 'en' } as typeof i18n} />);

    expect(screen.getByRole('region', { name: 'Reports' }).dataset.id).toBe('collections-berichte');
  });

  it('gives every named group its own fold-state id, whatever the script of its label', () => {
    const labels = ['設定', 'レポート', 'Ventas', 'Café', 'A & B', 'A B', '!!'];
    const base = props();
    const config = {
      ...base.payload.config,
      collections: labels.map((group, index) => ({
        admin: { group },
        labels: { plural: `C${index}` },
        slug: `c${index}`,
      })),
    };

    const grouped = {
      ...base,
      payload: { ...base.payload, config },
      permissions: {
        collections: Object.fromEntries(labels.map((_, index) => [`c${index}`, { read: true }])),
        globals: {},
      },
      visibleEntities: { collections: labels.map((_, index) => `c${index}`), globals: [] },
    } as unknown as ServerProps;

    render(<CollectionsSection {...grouped} />);

    const ids = labels.map((label) => screen.getByRole('region', { name: label }).dataset.id);

    expect(new Set(ids).size).toBe(labels.length);
    expect(ids).toEqual([
      'collections-設定',
      'collections-レポート',
      'collections-ventas',
      'collections-café',
      'collections-a-b',
      'collections-a-b-nfb7oy',
      'collections-1321dpz',
    ]);
  });
});
