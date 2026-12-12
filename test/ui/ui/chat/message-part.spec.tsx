import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MessagePart } from '../../../../packages/ui/src/chat/message-part';

describe('MessagePart', () => {
  it('renders known and unknown parts without throwing', () => {
    const { rerender } = render(<MessagePart part={{ type: 'text', text: 'Hello' }} />);

    expect(screen.getByText('Hello')).toBeTruthy();

    rerender(<MessagePart part={{ type: 'future-part', payload: true }} />);

    expect(screen.getByText('Unsupported message part: future-part')).toBeTruthy();
  });

  it('supports a custom fallback', () => {
    render(
      <MessagePart
        part={{ type: 'future-part', payload: true }}
        fallback={(part) => <span>{part.type}</span>}
      />,
    );

    expect(screen.getByText('future-part')).toBeTruthy();
  });

  it('renders nothing for a provider custom part, such as Anthropic message metadata', () => {
    const { container } = render(
      <MessagePart
        part={{ type: 'custom', kind: 'anthropic.message_start', providerMetadata: {} }}
        fallback={(part) => <span>{part.type}</span>}
      />,
    );

    expect(container.textContent).toBe('');
  });
});
