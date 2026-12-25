import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

async function loadPageContextButton() {
  return (await import('../../../../packages/ui/src/chat/page-context-button')).PageContextButton;
}

const tab = { active: true, id: 1, title: 'Example tab', url: 'https://example.com' };

describe('PageContextButton', () => {
  it('opens, toggles, and closes the tab menu', async () => {
    const PageContextButton = await loadPageContextButton();
    const addPageContext = vi.fn();
    const openTabs = Promise.resolve({ success: true, tabs: [tab] });

    render(
      <>
        <PageContextButton
          isLoading={false}
          getOpenTabs={() => openTabs}
          addPageContext={addPageContext}
          removePageContext={vi.fn()}
          selectedTabIds={new Set()}
        />
        <button>Outside</button>
      </>,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add tab context' }));
      await openTabs;
    });

    fireEvent.click(screen.getByText('Example tab'));

    expect(addPageContext).toHaveBeenCalledWith(1);

    await userEvent.click(screen.getByRole('button', { name: 'Outside' }));

    await waitFor(() => expect(screen.queryByText('Example tab')).toBeNull());
  });

  it('closes on Escape and gives focus back to the button', async () => {
    const PageContextButton = await loadPageContextButton();
    const user = userEvent.setup();

    render(
      <PageContextButton
        isLoading={false}
        getOpenTabs={vi.fn().mockResolvedValue({ success: true, tabs: [tab] })}
        addPageContext={vi.fn()}
        removePageContext={vi.fn()}
        selectedTabIds={new Set()}
      />,
    );

    const button = screen.getByRole('button', { name: 'Add tab context' });

    await user.click(button);
    await screen.findByText('Example tab');
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByText('Example tab')).toBeNull());

    expect(document.activeElement).toBe(button);
  });

  it('removes selected tab context', async () => {
    const PageContextButton = await loadPageContextButton();
    const addPageContext = vi.fn();
    const removePageContext = vi.fn();

    render(
      <>
        <PageContextButton
          isLoading={false}
          getOpenTabs={vi.fn().mockResolvedValue({ success: true, tabs: [tab] })}
          addPageContext={addPageContext}
          removePageContext={removePageContext}
          selectedTabIds={new Set([1])}
        />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add tab context' }));
    fireEvent.click(await screen.findByText('Example tab'));

    expect(removePageContext).toHaveBeenCalledWith(1);
    expect(addPageContext).not.toHaveBeenCalled();
  });

  it('keeps the menu closed when loading tabs fails', async () => {
    const PageContextButton = await loadPageContextButton();

    render(
      <>
        <PageContextButton
          isLoading={false}
          getOpenTabs={vi.fn().mockResolvedValue({ success: false })}
          addPageContext={vi.fn()}
          removePageContext={vi.fn()}
          selectedTabIds={new Set()}
        />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add tab context' }));
    await waitFor(() => expect(screen.queryByText('Add tabs')).toBeNull());
  });

  it('disables the trigger while loading', async () => {
    const PageContextButton = await loadPageContextButton();

    render(
      <>
        <PageContextButton
          isLoading
          getOpenTabs={vi.fn()}
          addPageContext={vi.fn()}
          removePageContext={vi.fn()}
          selectedTabIds={new Set()}
        />
      </>,
    );

    expect(
      (screen.getByRole('button', { name: 'Add tab context' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
