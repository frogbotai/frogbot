import { createHeadlessEditor } from '@lexical/headless';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';
import {
  $exportDocument,
  $importDocument,
  documentNodes,
} from '../../../../packages/ui/src/chat/artifacts/document/markdown';
import type { ArtifactAction } from '../../../../packages/ui/src/chat/artifacts/types';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';

const FIXTURE = `# Launch plan

## Goals

A paragraph with **bold**, *italic*, ~~struck~~, \`inline code\` and a [link](https://frogbot.ai).

> A quote that spans
> two lines.

- First
- Second
    - Nested

1. One
2. Two

- [ ] Open task
- [x] Done task

\`\`\`ts
const answer = 42;
\`\`\`

---

| Name | Notes |
| :--- | ---: |
| Pipe | a \\| b |
| **Bold** | [Acme](record:companies/42) |

See the source[^1].

[^1]: The launch brief.`;

function load(markdown: string) {
  const editor = createHeadlessEditor({
    nodes: [...documentNodes],
    onError: (error) => {
      throw error;
    },
  });

  editor.update(() => $importDocument(markdown), { discrete: true });

  return editor;
}

function roundTrip(markdown: string): string {
  return load(markdown)
    .getEditorState()
    .read(() => $exportDocument());
}

function nodeTypes(markdown: string): Set<string> {
  const types = new Set<string>();

  const walk = (node: { type: string; children?: unknown[] }) => {
    types.add(node.type);
    (node.children as { type: string; children?: unknown[] }[] | undefined)?.forEach(walk);
  };

  walk(load(markdown).getEditorState().toJSON().root);

  return types;
}

describe('document kind markdown', () => {
  it('round-trips every GFM node in the fixture unchanged', () => {
    expect(roundTrip(FIXTURE)).toBe(FIXTURE);
  });

  it('reads each GFM construct into its own node, not plain text', () => {
    expect([...nodeTypes(FIXTURE)].sort()).toEqual(
      expect.arrayContaining([
        'code',
        'footnote-definition',
        'footnote-reference',
        'heading',
        'horizontalrule',
        'list',
        'listitem',
        'quote',
        'record-link',
        'table',
        'tablecell',
        'tablerow',
      ]),
    );
  });
});

describe('document kind component', () => {
  const artifact = {
    id: 'd1',
    kind: 'document',
    title: 'Plan',
    revision: 1,
    updatedBy: 'agent' as const,
  };

  function renderDocument(props: { content: string; streaming: boolean }) {
    let actions: readonly ArtifactAction<string>[] = [];
    const setContent = vi.fn();

    const view = render(
      <DocumentArtifact
        artifact={artifact}
        setActions={(next) => {
          actions = next;
        }}
        setContent={setContent}
        setPanelContext={() => undefined}
        status="idle"
        {...(props.streaming
          ? { streaming: true, content: props.content }
          : { streaming: false, content: props.content })}
      />,
    );

    return { ...view, actions: () => actions, setContent };
  }

  it('renders plain markdown while streaming and the editor once streaming ends', () => {
    const { rerender, setContent } = renderDocument({ content: '# Plan\n\nDra', streaming: true });

    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Document' })).toBeNull();

    rerender(
      <DocumentArtifact
        artifact={artifact}
        content={'# Plan\n\nDraft.'}
        setActions={() => undefined}
        setContent={setContent}
        setPanelContext={() => undefined}
        status="idle"
        streaming={false}
      />,
    );

    expect(screen.getByRole('textbox', { name: 'Document' }).textContent).toContain('Draft.');
    expect(setContent).not.toHaveBeenCalled();
  });

  it('holds back a table row until it has streamed in whole', () => {
    renderDocument({
      content: '| Week | Goal |\n| --- | --- |\n| 1 | Ship |\n| 2 | Mile',
      streaming: true,
    });

    expect(screen.getByRole('table').textContent).toContain('Ship');
    expect(document.body.textContent).not.toContain('Mile');
  });

  it('undo never brings back content from before an outside update', () => {
    const { rerender, setContent } = renderDocument({ content: 'Mine', streaming: false });

    rerender(
      <DocumentArtifact
        artifact={artifact}
        content="The agent's version"
        setActions={() => undefined}
        setContent={setContent}
        setPanelContext={() => undefined}
        status="idle"
        streaming={false}
      />,
    );

    const editor = screen.getByRole('textbox', { name: 'Document' });

    expect(editor.textContent).toContain("The agent's version");

    act(() => {
      fireEvent.keyDown(editor, { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: true });
    });

    expect(editor.textContent).toContain("The agent's version");
    expect(setContent).not.toHaveBeenCalled();
  });

  it('passes the content picked to an action, and clears "Saved to Files." after a few seconds', async () => {
    const saveFile = vi.fn((_file: File) => Promise.resolve());
    const adapter = {
      loadManifest: () =>
        Promise.resolve({ agents: [], defaultAgent: 'general', transcribe: false, files: true }),
      saveFile,
    } as unknown as ChatPlatformAdapter;

    let actions: readonly ArtifactAction<string>[] = [];

    render(
      <ChatProvider adapter={adapter}>
        <DocumentArtifact
          artifact={artifact}
          content="# Plan"
          setActions={(next) => {
            actions = next;
          }}
          setContent={() => undefined}
          setPanelContext={() => undefined}
          status="idle"
          streaming={false}
        />
      </ChatProvider>,
    );

    await waitFor(() => expect(actions.map(({ label }) => label)).toContain('Save to Files'));

    vi.useFakeTimers();

    const save = actions.find(({ label }) => label === 'Save to Files')!;

    await act(async () => {
      await save.onSelect({ content: '# Plan, edited', title: 'Plan' });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(saveFile.mock.calls[0][0].size).toBe('# Plan, edited'.length);
    expect(screen.getByText('Saved to Files.')).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(4100));

    expect(screen.queryByText('Saved to Files.')).toBeNull();

    vi.useRealTimers();
  });

  it('edits the markdown in the Source view from the ••• menu', () => {
    const { actions, setContent } = renderDocument({ content: '# Plan', streaming: false });

    expect(actions().map(({ label }) => label)).toEqual(['Source', 'Download markdown']);

    act(() => void actions()[0]?.onSelect({ content: '# Plan', title: 'Plan' }));

    const source = screen.getByRole('textbox', { name: 'Markdown source' });

    fireEvent.change(source, { target: { value: '# Plan\n\nMore.' } });

    expect(setContent).toHaveBeenCalledWith('# Plan\n\nMore.');
  });
});
