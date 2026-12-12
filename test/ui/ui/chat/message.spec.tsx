import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { isFlagPart, renderFlagPart } from '../../../../packages/ui/src/chat/flag-parts';
import { Message } from '../../../../packages/ui/src/chat/message';
import { MessageParts } from '../../../../packages/ui/src/chat/message-parts';

describe('Message', () => {
  it.each(['system', 'user', 'assistant'] as const)('renders the %s role class', (role) => {
    const { container } = render(<Message role={role}>Hello</Message>);

    expect(container.querySelector('[data-message]')?.className).toBe(
      `fb-message fb-message--${role}`,
    );
  });

  it('renders its BEM inventory and passes through className', () => {
    const { container } = render(
      <Message role="user" actions={<button>Copy</button>} className="external-class">
        Hello
      </Message>,
    );

    const message = container.querySelector<HTMLDivElement>('[data-message]');

    expect(message?.dataset.role).toBe('user');
    expect(message?.className).toBe('fb-message fb-message--user external-class');
    expect(screen.getByText('Hello').parentElement?.className).toBe(
      'fb-message__body fb-message__body--user',
    );
    expect(screen.getByText('Hello').className).toBe(
      'fb-message__content fb-message__content--user',
    );
    expect(screen.getByRole('button', { name: 'Copy' }).parentElement?.className).toBe(
      'fb-message__actions',
    );
  });

  it('groups user images ahead of document tiles above the text bubble', () => {
    const { container } = render(
      <Message role="user">
        <MessageParts
          id="m1"
          role="user"
          dataRenderer={(part) => (isFlagPart(part) ? renderFlagPart : undefined)}
          parts={[
            {
              type: 'file',
              filename: 'Q3.pdf',
              mediaType: 'application/pdf',
              url: '/files/Q3.pdf',
            },
            {
              type: 'file',
              filename: 'chart.png',
              mediaType: 'image/png',
              url: '/files/chart.png',
            },
            {
              type: 'data-paste',
              data: { text: 'Pasted review notes' },
            } as never,
            { type: 'text', text: 'Which region grew the most?' },
          ]}
        />
      </Message>,
    );

    const attachments = container.querySelector('.fb-message__attachments')!;
    const images = attachments.querySelector('.fb-message__images')!;
    const files = attachments.querySelector('.fb-message__files')!;
    const bubble = container.querySelector('.fb-message__bubble')!;

    expect(images.compareDocumentPosition(files) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      attachments.compareDocumentPosition(bubble) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(images.querySelector('img')?.getAttribute('alt')).toBe('chart.png');
    expect(files.querySelectorAll('[data-testid="attachment-card"]')).toHaveLength(2);
    expect(files.querySelector('a')?.getAttribute('href')).toBe('/files/Q3.pdf');
    expect(bubble.textContent).toBe('Which region grew the most?');
  });

  it('renders no empty text bubble for an attachments-only user message', () => {
    const { container } = render(
      <Message role="user">
        <MessageParts
          id="m2"
          role="user"
          parts={[
            {
              type: 'file',
              filename: 'Q3.pdf',
              mediaType: 'application/pdf',
              url: '/files/Q3.pdf',
            },
            { type: 'data-panel-context', data: { kind: 'asset', id: '1' } } as never,
          ]}
        />
      </Message>,
    );

    expect(container.querySelector('.fb-message__attachments')).toBeTruthy();
    expect(container.querySelector('.fb-message__bubble')).toBeNull();
  });

  it('omits the content wrapper when Message receives attachments with no children', () => {
    const { container } = render(<Message role="user" attachments={<span>attachment</span>} />);

    expect(container.querySelector('.fb-message__attachments')?.textContent).toBe('attachment');
    expect(container.querySelector('.fb-message__content')).toBeNull();
  });

  it('keeps assistant file parts inline without splitting into user attachment rows', () => {
    const { container } = render(
      <Message role="assistant">
        <MessageParts
          id="m3"
          role="assistant"
          parts={[
            {
              type: 'file',
              filename: 'export.pdf',
              mediaType: 'application/pdf',
              url: '/files/export.pdf',
            },
            { type: 'text', text: 'Here is your export.' },
          ]}
        />
      </Message>,
    );

    expect(container.querySelector('.fb-message__attachments')).toBeNull();
    expect(screen.getByRole('link', { name: 'export.pdf' }).className).toBe(
      'fb-file-part fb-file-part--download',
    );
  });
});
