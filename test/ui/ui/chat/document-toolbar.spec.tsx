import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $getRoot, $isTextNode, BLUR_COMMAND, FOCUS_COMMAND, type LexicalEditor } from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';
import { linkAddress } from '../../../../packages/ui/src/chat/artifacts/document/document-toolbar';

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

  it('hides when focus leaves the document, and comes back when it returns', () => {
    const { editor } = renderDocument('Ship the plan today.');
    const outside = document.createElement('button');

    document.body.append(outside);
    selectFirstWord(editor, 4);

    act(() => {
      editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: outside }));
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();

    act(() => {
      editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent('focus'));
    });

    selectFirstWord(editor, 4);

    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();

    outside.remove();
  });

  it('stays while focus moves into the toolbar itself', () => {
    const { editor } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);

    const bold = screen.getByRole('button', { name: 'Bold' });

    act(() => {
      editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: bold }));
    });

    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
  });

  it('refuses a link scheme that could run code, and keeps the field open', () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    const field = screen.getByRole('textbox', { name: 'Link address' });

    fireEvent.change(field, { target: { value: 'javascript:alert(1)' } });
    fireEvent.submit(field);

    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(setContent).not.toHaveBeenCalled();
  });
});

describe('linkAddress', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['  example.com/a?b=1 ', 'https://example.com/a?b=1'],
    ['localhost:3000/x', 'https://localhost:3000/x'],
    ['https://frogbot.ai', 'https://frogbot.ai'],
    ['HTTP://frogbot.ai', 'HTTP://frogbot.ai'],
    ['mailto:a@b.co', 'mailto:a@b.co'],
    ['tel:+15551234', 'tel:+15551234'],
    ['javascript:alert(1)', undefined],
    ['data:text/html,x', undefined],
    ['', undefined],
  ])('%s → %s', (typed, expected) => {
    expect(linkAddress(typed)).toBe(expected);
  });
});
