import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $getRoot, $isTextNode, type LexicalEditor } from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';

const artifact = {
  id: 'd1',
  kind: 'document',
  title: 'Plan',
  revision: 1,
  updatedBy: 'agent' as const,
};

function renderDocument(content: string, focusComposer?: () => void) {
  const setContent = vi.fn();
  const setPanelContext = vi.fn();

  render(
    <DocumentArtifact
      artifact={artifact}
      content={content}
      setActions={() => undefined}
      setContent={setContent}
      setPanelContext={setPanelContext}
      status="idle"
      streaming={false}
      {...(focusComposer ? { focusComposer } : {})}
    />,
  );

  const root = screen.getByRole('textbox', { name: 'Document' }) as HTMLElement & {
    __lexicalEditor: LexicalEditor;
  };

  return { editor: root.__lexicalEditor, setContent, setPanelContext };
}

function selectFirstWord(editor: LexicalEditor, length: number) {
  act(() => {
    editor.update(
      () => {
        const text = $getRoot().getFirstDescendant();

        if ($isTextNode(text)) text.select(0, length);
      },
      { discrete: true },
    );
  });
}

describe('document selection toolbar', () => {
  it('shows only while text is selected', () => {
    const { editor } = renderDocument('Ship the plan today.');

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();

    selectFirstWord(editor, 4);

    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();

    act(() => {
      editor.update(
        () => {
          const text = $getRoot().getFirstDescendant();

          if ($isTextNode(text)) text.select(2, 2);
        },
        { discrete: true },
      );
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
  });

  it('bolds the selection and saves it as markdown', async () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('**Ship** the plan today.'));

    expect(screen.getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('turns the line into a checklist and back', async () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('- [ ] Ship the plan today.'));

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('Ship the plan today.'));
  });

  it('links the selection with the address typed', async () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'Link address' }), {
      target: { value: 'https://frogbot.ai' },
    });

    fireEvent.submit(screen.getByRole('textbox', { name: 'Link address' }));

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith('[Ship](https://frogbot.ai) the plan today.'),
    );
  });

  it('offers Ask only when the chat can take focus, and keeps the selection as context', async () => {
    const focusComposer = vi.fn();
    const { editor, setPanelContext } = renderDocument('Ship the plan today.', focusComposer);

    selectFirstWord(editor, 4);
    await waitFor(() => expect(setPanelContext).toHaveBeenLastCalledWith({ selection: 'Ship' }));
    fireEvent.click(screen.getByRole('button', { name: /Ask/ }));

    expect(focusComposer).toHaveBeenCalledOnce();
    expect(setPanelContext).toHaveBeenLastCalledWith({ selection: 'Ship' });
  });

  it('has no Ask without a chat to focus', () => {
    const { editor } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);

    expect(screen.queryByRole('button', { name: /Ask/ })).toBeNull();
  });
});
