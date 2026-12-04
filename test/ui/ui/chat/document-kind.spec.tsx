import { createHeadlessEditor } from '@lexical/headless';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';
import {
  $exportDocument,
  $importDocument,
  documentNodes,
} from '../../../../packages/ui/src/chat/artifacts/document/markdown';
import type { ArtifactAction } from '../../../../packages/ui/src/chat/artifacts/types';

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
    let actions: readonly ArtifactAction[] = [];
    const setContent = vi.fn();

    const view = render(
      <DocumentArtifact
        artifact={artifact}
        setActions={(next) => {
          actions = next;
        }}
        setContent={setContent}
        setPanelContext={() => undefined}
        {...props}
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
        streaming={false}
      />,
    );

    expect(screen.getByRole('textbox', { name: 'Document' }).textContent).toContain('Draft.');
    expect(setContent).not.toHaveBeenCalled();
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

  it('edits the markdown in the Source view from the ••• menu', () => {
    const { actions, setContent } = renderDocument({ content: '# Plan', streaming: false });

    expect(actions().map(({ label }) => label)).toEqual(['Source', 'Download markdown']);

    act(() => actions()[0]?.onSelect());

    const source = screen.getByRole('textbox', { name: 'Markdown source' });

    fireEvent.change(source, { target: { value: '# Plan\n\nMore.' } });

    expect(setContent).toHaveBeenCalledWith('# Plan\n\nMore.');
  });
});
