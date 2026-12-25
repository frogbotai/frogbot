import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SlidesPanel } from '../../../../examples/slides/src/slides/SlidesPanel';
import type {
  ArtifactAction,
  ArtifactViewBase,
  ArtifactViewProps,
} from '../../../../packages/ui/src/chat/artifacts/types';
import {
  type SidePanelContextValue,
  SidePanelHost,
  SidePanelProvider,
  useSidePanel,
} from '../../../../packages/ui/src/index';

const artifact = {
  id: '3',
  kind: 'deck',
  title: 'Launch',
  revision: 1,
  updatedBy: 'agent' as const,
};

type Deck = { slides: { title: string; body: string; notes?: string }[] };

const deck: Deck = {
  slides: [
    { title: 'Why now', body: '- Customers asked\n- Costs fell' },
    { title: 'Plan', body: '- Ship in May' },
  ],
};

function props(
  overrides: Partial<ArtifactViewBase<Deck>> & { content?: Deck; streaming?: boolean } = {},
): ArtifactViewProps<Deck> {
  const { content = deck, streaming = false, ...rest } = overrides;
  const base = {
    artifact,
    setActions: vi.fn(),
    setContent: vi.fn(),
    setPanelContext: vi.fn(),
    status: 'idle' as const,
    ...rest,
  };

  return streaming ? { ...base, streaming: true, content } : { ...base, streaming: false, content };
}

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

describe('the slides example kind', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('leaves Present on Esc, and keeps the side panel open', () => {
    vi.useFakeTimers();

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    let actions: readonly ArtifactAction<Deck>[] = [];

    render(
      <SidePanelProvider param={false}>
        <Capture />
        <SidePanelHost label="Chat panel">
          <SlidesPanel {...props({ setActions: (next) => void (actions = next) })} />
        </SidePanelHost>
      </SidePanelProvider>,
    );

    act(() => void panel.open({ id: 'artifact:3', kind: 'artifact', label: 'Launch' }));
    act(() => void actions[0]?.onSelect({ content: undefined, title: 'Launch' }));

    const presenting = screen.getByRole('dialog', { name: 'Presenting' });

    expect(document.activeElement).toBe(presenting);

    fireEvent.keyDown(document.body, { key: 'Escape' });

    act(() => {
      vi.runAllTimers();
    });

    expect(screen.queryByRole('dialog', { name: 'Presenting' })).toBeNull();
    expect(screen.getByLabelText('Title')).toBeTruthy();
  });

  it('draws partial content while the agent streams, read-only', () => {
    const partial = { slides: [{ title: 'Why now' }, {}] } as unknown as Deck;

    render(<SlidesPanel {...props({ content: partial, streaming: true })} />);

    expect(screen.getByRole('heading', { name: 'Why now' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Title').readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add slide' }).disabled).toBe(
      true,
    );
  });

  it('shows text and no edits to a person who may only view the deck', () => {
    const content = { slides: [{ title: 'Why now', body: '- Costs', notes: 'Pause here' }] };

    render(<SlidesPanel {...props({ content })} readOnly />);

    expect(screen.getByRole('heading', { name: 'Why now' })).toBeTruthy();
    expect(screen.getByRole('definition').textContent).toBe('Pause here');
    expect(screen.getByRole('term').textContent).toBe('Notes');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add slide' })).toBeNull();
  });

  it('says it is writing before the first slide arrives', () => {
    render(<SlidesPanel {...props({ content: {} as Deck, streaming: true })} />);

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

  it('tells the agent which slide is open and adds Present to the menu', () => {
    const setPanelContext = vi.fn();
    let actions: readonly ArtifactAction<Deck>[] = [];

    render(
      <SlidesPanel {...props({ setActions: (next) => void (actions = next), setPanelContext })} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));

    expect(setPanelContext).toHaveBeenLastCalledWith({ label: 'Slide 2', selection: 'Plan' });
    expect(actions.map(({ label }) => label)).toEqual(['Present']);
  });
});
