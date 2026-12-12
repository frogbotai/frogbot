import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  $createRangeSelection,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { describe, expect, it, vi } from 'vitest';

import { DocumentArtifact } from '../../../../packages/ui/src/chat/artifacts/document/document-artifact';

const artifact = {
  id: 'd1',
  kind: 'document',
  title: 'Plan',
  revision: 1,
  updatedBy: 'agent' as const,
};

const TABLE = '| Name | Owner | Due |\n| :--- | :---: | ---: |\n| Ship | Ana | Fri |';

function renderDocument(content: string) {
  const setContent = vi.fn();

  render(
    <DocumentArtifact
      artifact={artifact}
      content={content}
      setActions={() => undefined}
      setContent={setContent}
      setPanelContext={() => undefined}
      status="idle"
      streaming={false}
    />,
  );

  const root = screen.getByRole('textbox', { name: 'Document' }) as HTMLElement & {
    __lexicalEditor: LexicalEditor;
  };

  return { editor: root.__lexicalEditor, root, setContent };
}

function $findText(text: string) {
  const walk = (node: LexicalNode): LexicalNode | undefined => {
    if ($isTextNode(node) && node.getTextContent() === text) return node;

    return 'getChildren' in node && typeof node.getChildren === 'function'
      ? (node.getChildren() as LexicalNode[]).map(walk).find(Boolean)
      : undefined;
  };

  return walk($getRoot());
}

function caretIn(editor: LexicalEditor, text: string) {
  act(() => {
    editor.update(
      () => {
        const node = $findText(text);

        if ($isTextNode(node)) node.select(text.length, text.length);
      },
      { discrete: true },
    );
  });
}

function selectAll(editor: LexicalEditor, text: string) {
  act(() => {
    editor.update(
      () => {
        const node = $findText(text);

        if ($isTextNode(node)) node.select(0, text.length);
      },
      { discrete: true },
    );
  });
}

function selectAcross(editor: LexicalEditor, from: string, to: string) {
  act(() => {
    editor.update(
      () => {
        const anchor = $findText(from);
        const focus = $findText(to);
        const selection = $createRangeSelection();

        if (!anchor || !focus) return;

        selection.anchor.set(anchor.getKey(), 0, 'text');
        selection.focus.set(focus.getKey(), to.length, 'text');
        $setSelection(selection);
      },
      { discrete: true },
    );
  });
}

async function chooseTableAction(label: string) {
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: 'Table actions' }));
  await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: label }));
}

describe('document toolbar block actions', () => {
  it('turns the line into a numbered list', async () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectAll(editor, 'Ship the plan today.');
    fireEvent.click(screen.getByRole('button', { name: 'Numbered list' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('1. Ship the plan today.'));
  });

  it('turns the line into a code block from Text style', async () => {
    const user = userEvent.setup();
    const { editor, setContent } = renderDocument('const a = 1;');

    selectAll(editor, 'const a = 1;');
    await user.click(screen.getByRole('button', { name: /Text/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Code block' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('```\nconst a = 1;\n```'));
  });

  it('inserts a table with one header row after the selected line', async () => {
    const { editor, setContent } = renderDocument('Ship the plan today.');

    selectAll(editor, 'Ship the plan today.');
    fireEvent.click(screen.getByRole('button', { name: 'Insert table' }));

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        'Ship the plan today.\n\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |',
      ),
    );
  });

  it('offers Insert table at a clicked caret in an empty document, without the marks', async () => {
    const { editor, root, setContent } = renderDocument('');

    act(() => {
      editor.update(() => $getRoot().selectStart(), { discrete: true });
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();

    act(() => void root.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })));
    act(() => void document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })));

    const toolbar = await screen.findByRole('toolbar', { name: 'Formatting' });

    expect(within(toolbar).queryByRole('button', { name: 'Bold' })).toBeNull();

    fireEvent.click(within(toolbar).getByRole('button', { name: 'Insert table' }));

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |',
      ),
    );
  });

  it('keeps an empty line typed into quiet', () => {
    const { editor, root } = renderDocument('First\n\n');

    fireEvent.keyDown(root, { key: 'Enter' });

    act(() => {
      editor.update(() => $getRoot().getLastChild()?.selectStart(), { discrete: true });
    });

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
  });
});

describe('document toolbar in a table cell', () => {
  it('has no block actions in a cell, since a cell holds one line', () => {
    const { editor } = renderDocument(TABLE);

    selectAll(editor, 'Ship');

    const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });

    expect(within(toolbar).getByRole('button', { name: 'Bold' })).toBeTruthy();

    for (const name of ['Numbered list', 'Bulleted list', 'Checklist', 'Insert table']) {
      expect(within(toolbar).queryByRole('button', { name })).toBeNull();
    }

    expect(within(toolbar).queryByRole('button', { name: /Text/ })).toBeNull();
  });

  it('keeps the blank line two Enters make in a cell', async () => {
    const { editor, root, setContent } = renderDocument(
      '| Name | Due |\n| --- | --- |\n| Ship | Fri |',
    );

    caretIn(editor, 'Fri');
    fireEvent.keyDown(root, { key: 'Enter' });
    fireEvent.keyDown(root, { key: 'Enter' });

    act(() => {
      editor.update(
        () => {
          const selection = $getSelection();

          if ($isRangeSelection(selection)) selection.insertText('x');
        },
        { discrete: true },
      );
    });

    await waitFor(() => expect(setContent.mock.lastCall?.[0]).toContain('x'));

    expect(setContent).toHaveBeenLastCalledWith(
      '| Name | Due |\n| --- | --- |\n| Ship | Fri<br><br>x |',
    );
  });
});

describe('document toolbar code block', () => {
  it('puts three selected lines into one fenced block', async () => {
    const user = userEvent.setup();
    const { editor, setContent } = renderDocument('one\n\ntwo\n\nthree');

    selectAcross(editor, 'one', 'three');
    await user.click(screen.getByRole('button', { name: /Text/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Code block' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('```\none\ntwo\nthree\n```'));
  });
});

describe('document table actions', () => {
  it('shows the cell menu button only while the caret is in a table', () => {
    const { editor } = renderDocument(`Intro\n\n${TABLE}`);

    caretIn(editor, 'Intro');

    expect(screen.queryByRole('button', { name: 'Table actions' })).toBeNull();

    caretIn(editor, 'Ana');

    expect(screen.getByRole('button', { name: 'Table actions' })).toBeTruthy();
  });

  it('lists the row, column and table actions', async () => {
    const user = userEvent.setup();
    const { editor } = renderDocument(TABLE);

    caretIn(editor, 'Ana');
    await user.click(screen.getByRole('button', { name: 'Table actions' }));

    expect(
      within(await screen.findByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Insert row above',
      'Insert row below',
      'Insert column left',
      'Insert column right',
      'Delete row',
      'Delete column',
      'Delete table',
    ]);
  });

  it('inserts a column left and keeps each alignment on its column', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    caretIn(editor, 'Ana');
    await chooseTableAction('Insert column left');

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '| Name |  | Owner | Due |\n| :--- | --- | :---: | ---: |\n| Ship |  | Ana | Fri |',
      ),
    );
  });

  it('inserts a column right of a selection across columns, after its last column', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    selectAcross(editor, 'Ship', 'Fri');
    await chooseTableAction('Insert column right');

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '| Name | Owner | Due |  |\n| :--- | :---: | ---: | --- |\n| Ship | Ana | Fri |  |',
      ),
    );
  });

  it('inserts a column left of a backwards selection, before its first column', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    selectAcross(editor, 'Fri', 'Ship');
    await chooseTableAction('Insert column left');

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '|  | Name | Owner | Due |\n| --- | :--- | :---: | ---: |\n|  | Ship | Ana | Fri |',
      ),
    );
  });

  it('deletes a column and its alignment', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    caretIn(editor, 'Ana');
    await chooseTableAction('Delete column');

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '| Name | Due |\n| :--- | ---: |\n| Ship | Fri |',
      ),
    );
  });

  it('inserts a row above the header and makes the new row the one header', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    caretIn(editor, 'Owner');
    await chooseTableAction('Insert row above');

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '|  |  |  |\n| :--- | :---: | ---: |\n| Name | Owner | Due |\n| Ship | Ana | Fri |',
      ),
    );

    expect(document.querySelectorAll('th')).toHaveLength(3);
  });

  it('deletes the header row and promotes the next row', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    caretIn(editor, 'Owner');
    await chooseTableAction('Delete row');

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith('| Ship | Ana | Fri |\n| :--- | :---: | ---: |'),
    );

    expect(document.querySelectorAll('th')).toHaveLength(3);
  });

  it('deletes the table', async () => {
    const { editor, setContent } = renderDocument(`Intro\n\n${TABLE}`);

    caretIn(editor, 'Ana');
    await chooseTableAction('Delete table');

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith('Intro'));
  });

  it('opens the cell menu on a right-click, on the cell clicked', async () => {
    const { editor, setContent } = renderDocument(TABLE);

    caretIn(editor, 'Ship');

    const cell = screen.getByText('Fri').closest('td');

    expect(cell).toBeTruthy();
    expect(fireEvent.contextMenu(cell as HTMLElement)).toBe(false);

    const menu = await screen.findByRole('menu');

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete column' }));

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '| Name | Owner |\n| :--- | :---: |\n| Ship | Ana |',
      ),
    );
  });

  it('leaves the right-click menu alone outside a table', () => {
    const { root } = renderDocument(`Intro\n\n${TABLE}`);

    expect(fireEvent.contextMenu(screen.getByText('Intro'))).toBe(true);
    expect(root).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens the cell menu with Shift+F10', async () => {
    const { editor, root } = renderDocument(TABLE);

    caretIn(editor, 'Ana');
    fireEvent.keyDown(root, { key: 'F10', shiftKey: true });

    expect(await screen.findByRole('menu')).toBeTruthy();
  });

  it('adds a row with Tab in the last cell, and undo takes it back', async () => {
    const { editor, root, setContent } = renderDocument(TABLE);

    caretIn(editor, 'Fri');
    fireEvent.keyDown(root, { key: 'Tab' });

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith(`${TABLE}\n|  |  |  |`));

    fireEvent.keyDown(root, { key: 'z', ctrlKey: true });

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith(TABLE));
  });

  it('adds a row or a column from the hover buttons at the last row and column', async () => {
    const { root, setContent } = renderDocument(TABLE);

    fireEvent.mouseMove(screen.getByText('Fri'));

    expect(screen.getByRole('button', { name: 'Add column' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));

    await waitFor(() => expect(setContent).toHaveBeenLastCalledWith(`${TABLE}\n|  |  |  |`));

    fireEvent.mouseMove(screen.getByText('Due'));

    expect(screen.queryByRole('button', { name: 'Add row' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));

    await waitFor(() =>
      expect(setContent).toHaveBeenLastCalledWith(
        '| Name | Owner | Due |  |\n| :--- | :---: | ---: | --- |\n| Ship | Ana | Fri |  |\n|  |  |  |  |',
      ),
    );

    fireEvent.mouseLeave(root);

    expect(screen.queryByRole('button', { name: 'Add column' })).toBeNull();
  });

  it('aligns each cell as its divider token says, and keeps that after a column is inserted', async () => {
    const { editor, root } = renderDocument(TABLE);
    const aligns = () =>
      [...root.querySelectorAll<HTMLElement>('tr:last-child > td')].map(
        (cell) => cell.dataset.align ?? 'start',
      );

    await waitFor(() => expect(aligns()).toEqual(['start', 'center', 'right']));

    caretIn(editor, 'Ship');
    fireEvent.contextMenu(screen.getByText('Ship'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Insert column right' }));

    await waitFor(() => expect(aligns()).toEqual(['start', 'start', 'center', 'right']));
  });

  it('keeps short cells on one line and gives long cells a wider minimum', async () => {
    const long = 'Beta outreach to ten design partners before the pilot';
    const { root } = renderDocument(`| Task | Due |\n| --- | --- |\n| ${long} | Jan 14 |`);

    await waitFor(() =>
      expect(screen.getByText(long).closest('td')!.hasAttribute('data-long')).toBe(true),
    );

    expect(screen.getByText('Jan 14').closest('td')!.hasAttribute('data-short')).toBe(true);
    expect(root.querySelector('td[data-long][data-short]')).toBeNull();
  });
});
