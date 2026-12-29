import {
  MentionFeature,
  mentionInitials,
  mentionsOf,
  type SerializedMentionNode,
} from '@frogbotai/richtext-lexical';
import { $createMentionNode, MentionNode } from '@frogbotai/richtext-lexical/client';
import { convertLexicalToHTML, MentionHTMLConverter } from '@frogbotai/richtext-lexical/html';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
} from '@frogbotai/richtext-lexical/lexical';
import { createHeadlessEditor } from '@frogbotai/richtext-lexical/lexical/headless';
import {
  convertLexicalToPlaintext,
  MentionPlaintextConverter,
} from '@frogbotai/richtext-lexical/plaintext';
import {
  type DefaultNodeTypes,
  type JSXConvertersFunction,
  MentionJSXConverter,
  RichText,
} from '@frogbotai/richtext-lexical/react';
import { editorConfigFactory } from '@payloadcms/richtext-lexical';
import type { SanitizedConfig } from 'payload';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const config = {
  admin: { user: 'people' },
  collections: [
    { slug: 'people', auth: {}, admin: { useAsTitle: 'name' } },
    { slug: 'posts', admin: {} },
    { slug: 'deals', admin: { useAsTitle: 'name' }, labels: { plural: 'Deals', singular: 'Deal' } },
  ],
} as unknown as SanitizedConfig;

const mention = (
  value: number | string,
  label: string,
  extra: Partial<SerializedMentionNode> = {},
): SerializedMentionNode => ({
  label,
  relationTo: 'people',
  type: 'mention',
  value,
  version: 1,
  ...extra,
});

const people = {
  auth: true,
  avatarFields: [],
  label: 'people',
  slug: 'people',
  titleField: 'name',
};

const state = {
  root: {
    children: [
      {
        children: [
          mention(7, 'Sam'),
          {
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text: ' can you check?',
            type: 'text',
            version: 1,
          },
          mention(9, 'Ana'),
          mention(7, 'Sam'),
        ],
        direction: null,
        format: '',
        indent: 0,
        textFormat: 0,
        type: 'paragraph',
        version: 1,
      },
    ],
    direction: null,
    format: '',
    indent: 0,
    type: 'root',
    version: 1,
  },
};

describe('MentionFeature', () => {
  it('searches the admin user collection by its title field', () => {
    const editorConfig = editorConfigFactory.fromFeatures({ config, features: [MentionFeature()] });
    const feature = editorConfig.resolvedFeatureMap.get('mention');

    expect(feature?.clientFeatureProps).toEqual({
      agents: [],
      api: '/api',
      avatar: 'default',
      collections: [people],
    });
    expect(feature?.ClientFeature).toBe('@frogbotai/richtext-lexical/client#MentionFeatureClient');
    expect(editorConfig.features.nodes.map(({ node }) => node)).toContain(MentionNode);
  });

  it("reads each person's photo, and asks Gravatar only when admin.avatar says so", () => {
    const avatar = {
      name: 'avatar',
      type: 'upload',
      admin: { custom: { frogbot: { kind: { type: 'avatar' } } } },
    };

    const withPhotos = {
      admin: { avatar: 'gravatar', user: 'people' },
      collections: [{ slug: 'people', auth: {}, admin: { useAsTitle: 'name' }, fields: [avatar] }],
    } as unknown as SanitizedConfig;

    const feature = editorConfigFactory
      .fromFeatures({ config: withPhotos, features: [MentionFeature()] })
      .resolvedFeatureMap.get('mention');

    expect(feature?.clientFeatureProps).toMatchObject({
      avatar: 'gravatar',
      collections: [{ avatarFields: ['avatar', 'avatarURL'] }],
    });
  });

  it('searches each listed collection by its own title field, and lists agents', () => {
    const feature = editorConfigFactory
      .fromFeatures({
        config,
        features: [
          MentionFeature({ agents: ['assistant'], relationTo: ['people', 'deals', 'posts'] }),
        ],
      })
      .resolvedFeatureMap.get('mention');

    expect(feature?.clientFeatureProps).toEqual({
      agents: ['assistant'],
      api: '/api',
      avatar: 'default',
      collections: [
        people,
        { auth: false, avatarFields: [], label: 'Deals', slug: 'deals', titleField: 'name' },
        { auth: false, avatarFields: [], label: 'posts', slug: 'posts', titleField: 'id' },
      ],
    });
  });

  it("looks names up in the app's default locale when every locale is read", async () => {
    const { features } = editorConfigFactory.fromFeatures({
      config: { ...config, localization: { defaultLocale: 'es' } } as unknown as SanitizedConfig,
      features: [MentionFeature()],
    });

    const load = vi.fn((_key: string) => Promise.resolve({ id: 7, name: 'Samuel' }));
    const node = mention(7, 'Sam');
    const populationPromises: Promise<void>[] = [];

    for (const hook of features.nodeHooks?.afterRead?.get('mention') ?? []) {
      await hook({
        node,
        populationPromises,
        req: { locale: 'all', payloadDataLoader: { load } },
      } as unknown as Parameters<typeof hook>[0]);
    }

    await Promise.all(populationPromises);

    expect(load.mock.calls[0]?.[0]).toContain('"es"');
    expect(node.label).toBe('Samuel');
  });

  it('rejects a collection that does not exist', () => {
    expect(() =>
      editorConfigFactory.fromFeatures({
        config,
        features: [MentionFeature({ relationTo: 'ghosts' })],
      }),
    ).toThrow("Collection 'ghosts' does not exist");

    expect(() =>
      editorConfigFactory.fromFeatures({
        config,
        features: [MentionFeature({ relationTo: ['people', 'ghosts'] })],
      }),
    ).toThrow("Collection 'ghosts' does not exist");
  });

  it('round-trips a mention through a headless editor', () => {
    const editor = createHeadlessEditor({ nodes: [MentionNode] });

    editor.update(
      () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createMentionNode({ chipId: 'c1', label: 'Sam', relationTo: 'people', value: 7 }),
            $createTextNode(' hi '),
            $createMentionNode({ kind: 'agent', label: 'Assistant', value: 'assistant' }),
          ),
        );
      },
      { discrete: true },
    );

    const json = editor.getEditorState().toJSON();
    const paragraph = json.root.children[0] as unknown as { children: SerializedMentionNode[] };

    expect(paragraph.children[0]).toEqual(mention(7, 'Sam', { chipId: 'c1' }));
    expect(paragraph.children[2]).toEqual({
      chipId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      kind: 'agent',
      label: 'Assistant',
      type: 'mention',
      value: 'assistant',
      version: 1,
    });
    expect(editor.getEditorState().read(() => $getRoot().getTextContent())).toBe(
      '@Sam hi @Assistant',
    );

    const copy = createHeadlessEditor({ nodes: [MentionNode] });

    copy.setEditorState(copy.parseEditorState(json));

    const again = copy.getEditorState().toJSON().root.children[0] as unknown as {
      children: SerializedMentionNode[];
    };

    expect(again.children.map((node) => node.chipId)).toEqual([
      'c1',
      undefined,
      paragraph.children[2].chipId,
    ]);
  });

  it('gives each new chip its own id, so two chips for one person differ', () => {
    const editor = createHeadlessEditor({ nodes: [MentionNode] });

    editor.update(
      () => {
        $getRoot().append(
          $createParagraphNode().append(
            $createMentionNode({ label: 'Sam', relationTo: 'people', value: 7 }),
            $createMentionNode({ label: 'Sam', relationTo: 'people', value: 7 }),
          ),
        );
      },
      { discrete: true },
    );

    const paragraph = editor.getEditorState().toJSON().root.children[0] as unknown as {
      children: SerializedMentionNode[];
    };

    const [first, second] = paragraph.children.map((node) => node.chipId);

    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);
  });

  it('lists nothing for an empty value', () => {
    expect(mentionsOf(state).map(({ value }) => value)).toEqual([7, 9, 7]);
    expect(mentionsOf(null)).toEqual([]);
    expect(mentionsOf({ root: { children: [{ type: 'mention', value: '' }] } })).toHaveLength(1);
  });

  it('lists every chip with its id, collection or agent, and place, including block content', () => {
    const paragraph = (...children: unknown[]) => ({ children, type: 'paragraph', version: 1 });
    const nested = {
      root: {
        children: [paragraph(mention(3, 'Lumen', { chipId: 'n1', relationTo: 'deals' }))],
        type: 'root',
      },
    };

    const value = {
      root: {
        children: [
          paragraph(
            mention(7, 'Sam', { chipId: 'a' }),
            mention(7, 'Sam', { chipId: 'b' }),
            mention('assistant', 'Assistant', {
              chipId: 'c',
              kind: 'agent',
              relationTo: undefined,
            }),
          ),
          {
            fields: { blockType: 'callout', content: nested, rows: [{ body: nested }] },
            type: 'block',
            version: 1,
          },
          paragraph({ fields: { blockType: 'badge', note: nested }, type: 'inlineBlock' }),
        ],
        type: 'root',
      },
    };

    const found = mentionsOf(value);

    expect(
      found.map(({ chipId, kind, relationTo, value: id }) => ({ chipId, id, kind, relationTo })),
    ).toEqual([
      { chipId: 'a', id: 7, kind: 'record', relationTo: 'people' },
      { chipId: 'b', id: 7, kind: 'record', relationTo: 'people' },
      { chipId: 'c', id: 'assistant', kind: 'agent', relationTo: undefined },
      { chipId: 'n1', id: 3, kind: 'record', relationTo: 'deals' },
      { chipId: 'n1', id: 3, kind: 'record', relationTo: 'deals' },
      { chipId: 'n1', id: 3, kind: 'record', relationTo: 'deals' },
    ]);
    expect(found[1].path).toEqual(['root', 'children', 0, 'children', 1]);
    expect(found[3].path).toEqual([
      'root',
      'children',
      1,
      'fields',
      'content',
      'root',
      'children',
      0,
      'children',
      0,
    ]);
    expect(found[4].path.slice(0, 7)).toEqual(['root', 'children', 1, 'fields', 'rows', 0, 'body']);
  });

  it('renders @Name with the plain-text, HTML and JSX converters', () => {
    const data = state as unknown as Parameters<typeof convertLexicalToPlaintext>[0]['data'];

    expect(convertLexicalToPlaintext({ converters: MentionPlaintextConverter, data })).toBe(
      '@Sam can you check?@Ana@Sam',
    );

    const html = convertLexicalToHTML({
      converters: ({ defaultConverters }) => ({ ...defaultConverters, ...MentionHTMLConverter }),
      data,
      disableContainer: true,
    });

    expect(html).toContain('<span class="mention" data-id="7">@Sam</span>');

    const jsxConverters: JSXConvertersFunction<DefaultNodeTypes> = ({ defaultConverters }) => ({
      ...defaultConverters,
      ...MentionJSXConverter,
    });

    const jsx = renderToStaticMarkup(
      createElement(RichText<DefaultNodeTypes>, { converters: jsxConverters, data }),
    );

    expect(jsx).toContain(
      '<span class="mention" data-id="9"><span aria-hidden="true" class="fb-mention__avatar">A</span><span class="fb-mention__name">Ana</span></span>',
    );
  });

  it('escapes names in HTML', () => {
    const html = convertLexicalToHTML({
      converters: ({ defaultConverters }) => ({ ...defaultConverters, ...MentionHTMLConverter }),
      data: {
        root: {
          ...state.root,
          children: [{ ...state.root.children[0], children: [mention('1"', '<b>')] }],
        },
      } as unknown as Parameters<typeof convertLexicalToHTML>[0]['data'],
      disableContainer: true,
    });

    expect(html).toContain('data-id="1&quot;">@&lt;b&gt;</span>');
  });
});

describe('a chip the reader cannot read', () => {
  it('renders "No access" with no initials in every converter', () => {
    const denied = {
      root: {
        ...state.root,
        children: [{ ...state.root.children[0], children: [mention(7, '')] }],
      },
    } as unknown as Parameters<typeof convertLexicalToPlaintext>[0]['data'];

    expect(convertLexicalToPlaintext({ converters: MentionPlaintextConverter, data: denied })).toBe(
      '@No access',
    );

    const jsx = renderToStaticMarkup(
      createElement(RichText<DefaultNodeTypes>, {
        converters: ({ defaultConverters }) => ({ ...defaultConverters, ...MentionJSXConverter }),
        data: denied,
      }),
    );

    expect(jsx).toContain(
      '<span class="mention mention--denied" data-id="7"><span class="fb-mention__name">No access</span></span>',
    );
  });
});

describe('mentionInitials', () => {
  it('takes up to two initials from a name, or the first letter of an email', () => {
    expect(mentionInitials('Sam Lee')).toBe('SL');
    expect(mentionInitials('Ana')).toBe('A');
    expect(mentionInitials('ro@example.com')).toBe('R');
    expect(mentionInitials('')).toBe('?');
  });
});
