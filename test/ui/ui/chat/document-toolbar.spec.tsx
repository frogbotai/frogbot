import { TOGGLE_LINK_COMMAND } from '@lexical/link';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  $getRoot,
  $isTextNode,
  BLUR_COMMAND,
  FOCUS_COMMAND,
  FORMAT_TEXT_COMMAND,
  type LexicalEditor,
} from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';
import { linkAddress } from '../../../../packages/ui/src/chat/artifacts/document/link-address';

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

  it('refuses a javascript: link from any source, not only the toolbar', async () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);

    act(() => {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, 'javascript:alert(1)');
      editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold');
    });

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('**Ship** the plan today.'));
  });

  it('marks a tab-split javascript: address invalid, with the reason as visible text', () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    const field = screen.getByRole('textbox', { name: 'Link address' });

    fireEvent.change(field, { target: { value: 'java\tscript:alert(1)' } });
    fireEvent.submit(field);

    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Use a web, email or phone link',
    );
    expect(setContent).not.toHaveBeenCalled();
  });

  it('opens a fresh link field without the old invalid mark', () => {
    const { editor } = renderDocument('Ship the plan today.');

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    const field = screen.getByRole('textbox', { name: 'Link address' });

    fireEvent.change(field, { target: { value: 'javascript:x' } });
    fireEvent.submit(field);

    expect(field.getAttribute('aria-invalid')).toBe('true');

    act(() => {
      editor.update(
        () => {
          const text = $getRoot().getFirstDescendant();

          if ($isTextNode(text)) text.select(2, 2);
        },
        { discrete: true },
      );
    });

    expect(screen.queryByRole('textbox', { name: 'Link address' })).toBeNull();

    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      screen.getByRole('textbox', { name: 'Link address' }).getAttribute('aria-invalid'),
    ).toBeNull();
  });

  it('hides when focus goes from the link field to the composer', () => {
    const { editor } = renderDocument('Ship the plan today.');
    const composer = document.createElement('textarea');

    document.body.append(composer);
    selectFirstWord(editor, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    const field = screen.getByRole('textbox', { name: 'Link address' });

    act(() => {
      editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: field }));
      field.focus();
    });

    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();

    act(() => {
      composer.focus();
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();

    composer.remove();
  });

  it('hides when focus goes from a toolbar button to the composer', () => {
    const { editor } = renderDocument('Ship the plan today.');
    const composer = document.createElement('textarea');

    document.body.append(composer);
    selectFirstWord(editor, 4);

    const bold = screen.getByRole('button', { name: 'Bold' });

    act(() => {
      editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: bold }));
      bold.focus();
    });

    act(() => {
      composer.focus();
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();

    composer.remove();
  });

  it('hides when focus moves into an unrelated menu elsewhere on the page', () => {
    const { editor } = renderDocument('Ship the plan today.');
    const menu = document.createElement('div');
    const item = document.createElement('button');

    menu.setAttribute('role', 'menu');
    menu.append(item);
    document.body.append(menu);
    selectFirstWord(editor, 4);

    act(() => {
      editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: item }));
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();

    menu.remove();
  });
});

describe('linkAddress', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['  example.com/a?b=1 ', 'https://example.com/a?b=1'],
    ['localhost:3000/x', 'https://localhost:3000/x'],
    ['example.com:8080', 'https://example.com:8080'],
    ['https://frogbot.ai', 'https://frogbot.ai'],
    ['HTTP://frogbot.ai', 'HTTP://frogbot.ai'],
    ['mailto:a@b.co', 'mailto:a@b.co'],
    ['tel:+15551234', 'tel:+15551234'],
    ['tel:5551234', 'tel:5551234'],
    ['user@example.com', 'mailto:user@example.com'],
    ['+1 555 0100', 'tel:+1 555 0100'],
    ['javascript:alert(1)', undefined],
    ['javascript:1', undefined],
    ['java\tscript:alert(1)', undefined],
    ['java\nscript:alert(1)', undefined],
    ['\u0001javascript:alert(1)', undefined],
    ['http://exa mple.com', undefined],
    ['/path', undefined],
    ['#frag', undefined],
    ['data:text/html,x', undefined],
    ['', undefined],
  ])('%j → %j', (typed, expected) => {
    expect(linkAddress(typed)).toBe(expected);
  });

  it.each(['tel:5551234', 'example.com', 'localhost:3000', 'user@example.com'])(
    'links %j only to an address that parses',
    (typed) => {
      expect(() => new URL(linkAddress(typed) ?? '')).not.toThrow();
    },
  );
});
