import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AgentHome } from '../../../../packages/ui/src/chat/agent-home';

describe('AgentHome', () => {
  it('shows the agent, its description and starters, and hands a clicked starter over', () => {
    const onStarter = vi.fn();

    render(
      <AgentHome
        avatar="/q.png"
        description="Asks the right questions before it plans your work."
        name="Questioner agent"
        onStarter={onStarter}
        starters={['Plan a launch', 'Review my brief']}
        userName="Ada"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Questioner agent' })).not.toBeNull();
    expect(screen.getByText('Asks the right questions before it plans your work.')).not.toBeNull();
    expect(screen.queryByText(/Ada/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Review my brief' }));

    expect(onStarter).toHaveBeenCalledWith('Review my brief');
  });

  it('shows the logo without an avatar, and no starters row without starters', () => {
    const { container } = render(<AgentHome logo={<svg data-testid="logo" />} name="Searcher" />);

    expect(screen.getByTestId('logo')).not.toBeNull();
    expect(container.querySelector('.fb-agent-home__starters')).toBeNull();
    expect(container.querySelector('.fb-agent-home__description')).toBeNull();
  });
});
