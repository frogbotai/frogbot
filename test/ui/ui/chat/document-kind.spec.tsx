import { createHeadlessEditor } from '@lexical/headless';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $getRoot, $isElementNode } from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';
import {
  $exportDocument,
  $importDocument,
  documentNodes,
} from '../../../../packages/ui/src/chat/artifacts/document/markdown';
import type { ArtifactAction } from '../../../../packages/ui/src/chat/artifacts/types';
import { Markdown } from '../../../../packages/ui/src/chat/markdown';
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

describe('document kind tables', () => {
  it('writes a line break in a cell as <br> and reads it back, two in a row included', () => {
    const table = '| A | B |\n| :--- | ---: |\n| one<br>two | x<br><br>y |';

    expect(roundTrip(table)).toBe(table);
    expect(
      load(table)
        .getEditorState()
        .read(() => $getRoot().getTextContent()),
    ).toContain('one\ntwo');
  });

  it('keeps <br> as text in inline code, escaped, and outside a table', () => {
    const editor = load('| A | B |\n| --- | --- |\n| `x<br>y` | \\<br> |\n\nplain <br>');
    const text = editor.getEditorState().read(() => $getRoot().getTextContent());

    expect(text).toContain('x<br>y');
    expect(text).toContain('<br>\n\nplain <br>');
    expect(roundTrip('| A | B |\n| --- | --- |\n| `x<br>y` | &#60;br> |')).toBe(
      '| A | B |\n| --- | --- |\n| `x<br>y` | &#60;br> |',
    );
  });

  it('leaves pipe lines without a divider on the second line as a paragraph, as the chat does', () => {
    const lines = '| a |\n| b |';
    const { container } = render(<Markdown>{lines}</Markdown>);

    expect(container.querySelector('table')).toBeNull();
    expect(nodeTypes(lines).has('table')).toBe(false);
    expect(roundTrip(lines)).toBe(lines);
  });

  it('needs as many divider cells as header cells to read a table, as GFM does', () => {
    expect(nodeTypes('| a | b |\n| --- |\n| 1 | 2 |').has('table')).toBe(false);
  });

  it('keeps a later divider-looking row as a body row, and the first alignment', () => {
    const markdown = '| A |\n| --- |\n| x |\n| B |\n| :---: |\n| y |';
    const { container } = render(<Markdown>{markdown}</Markdown>);

    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it('keeps a body row whose cells are only dashes', () => {
    const table = '| A | B |\n| --- | --- |\n| - | - |';
    const { container } = render(<Markdown>{table}</Markdown>);

    expect(container.querySelectorAll('tbody td')).toHaveLength(2);
    expect(roundTrip(table)).toBe(table);
  });

  it('reads <br> after an escaped backslash as a break, as the chat does', () => {
    const table = '| A |\n| --- |\n| a\\\\<br>b |';
    const { container } = render(<Markdown>{table}</Markdown>);

    expect(container.querySelector('td br')).not.toBeNull();
    expect(
      load(table)
        .getEditorState()
        .read(() => $getRoot().getTextContent()),
    ).toContain('a\\\nb');
    expect(roundTrip(table)).toBe(table);
  });

  it('writes the divider after the first row whatever its cells say', () => {
    const editor = load('| A | B |\n| :--- | --- |\n| 1 | 2 |');

    editor.update(
      () => {
        const table = $getRoot().getFirstChild();

        if (!$isElementNode(table)) return;

        table.getFirstChild()?.remove();
      },
      { discrete: true },
    );

    expect(editor.getEditorState().read($exportDocument)).toBe('| 1 | 2 |\n| :--- | --- |');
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

  function renderDocument(props: { content: string; streaming: boolean; readOnly?: boolean }) {
    let actions: readonly ArtifactAction<string>[] = [];
    const setContent = vi.fn();

    const view = render(
      <DocumentArtifact
        artifact={artifact}
        readOnly={props.readOnly}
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

  it('shows a shared document and its source without editing controls for a viewer', () => {
    const { actions } = renderDocument({ content: '# Plan', streaming: false, readOnly: true });

    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();

    act(() => void actions()[0]?.onSelect({ content: '# Plan', title: 'Plan' }));

    expect(
      screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Markdown source' }).readOnly,
    ).toBe(true);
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
