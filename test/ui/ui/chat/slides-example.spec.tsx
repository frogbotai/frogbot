import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SlidesPanel } from '../../../../examples/slides/src/slides/SlidesPanel';
import type { ArtifactAction } from '../../../../packages/ui/src/chat/artifacts/types';

const artifact = {
  id: '3',
  kind: 'slides',
  title: 'Launch',
  revision: 1,
  updatedBy: 'agent' as const,
};

const deck = {
  slides: [
    { title: 'Why now', body: '- Customers asked\n- Costs fell' },
    { title: 'Plan', body: '- Ship in May' },
  ],
};

function props(overrides: Partial<Parameters<typeof SlidesPanel>[0]> = {}) {
  return {
    artifact,
    content: deck,
    setActions: vi.fn(),
    setContent: vi.fn(),
    setPanelContext: vi.fn(),
    streaming: false,
    ...overrides,
  };
}

describe('the slides example kind', () => {
  it('draws partial content while the agent streams, read-only', () => {
    const partial = { slides: [{ title: 'Why now' }, {}] } as unknown as typeof deck;

    render(<SlidesPanel {...props({ content: partial, streaming: true })} />);

    expect(screen.getByRole('heading', { name: 'Why now' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Title').readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add slide' }).disabled).toBe(
      true,
    );
  });

  it('says it is writing before the first slide arrives', () => {
    render(<SlidesPanel {...props({ content: {} as typeof deck, streaming: true })} />);

    expect(screen.getByText('Writing slides…')).toBeTruthy();
  });

  it("saves the person's edit as the whole next deck", () => {
    const setContent = vi.fn();

    render(<SlidesPanel {...props({ setContent })} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Why today' } });

    expect(setContent).toHaveBeenCalledWith({
      slides: [{ title: 'Why today', body: deck.slides[0].body }, deck.slides[1]],
    });
  });

  it('names the slide in the composer chip and adds Present to the menu', () => {
    const setPanelContext = vi.fn();
    let actions: readonly ArtifactAction[] = [];

    render(
      <SlidesPanel {...props({ setActions: (next) => void (actions = next), setPanelContext })} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));

    expect(setPanelContext).toHaveBeenLastCalledWith({ label: 'Slide 2', selection: 'Plan' });
    expect(actions.map(({ label }) => label)).toEqual(['Present']);
  });
});
