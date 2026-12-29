import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Dot,
  OptionPill,
  ShimmerEffect,
  Textarea,
} from '../../../../packages/ui/src/index';

it('renders display primitives with variants and BEM classes', () => {
  render(
    <>
      <Badge variant="success">Ready</Badge>
      <Alert variant="warning">
        <div>
          <AlertTitle>Warning</AlertTitle>
          <AlertDescription>Check this.</AlertDescription>
        </div>
      </Alert>
      <Textarea aria-label="Notes" />
      <Dot variant="destructive" animation />
      <ShimmerEffect />
    </>,
  );

  expect(screen.getByText('Ready').className).toContain('fb-badge--success');
  expect(screen.getByRole('alert').className).toContain('fb-alert--warning');
  expect(screen.getByRole('textbox').className).toContain('fb-textarea');
  expect(document.querySelector('.fb-shimmer__shine')).toBeTruthy();
});

it('leaves the sweep out of a still shimmer', () => {
  const { container } = render(<ShimmerEffect className="x" still />);

  expect(container.innerHTML).toBe('<div class="fb-shimmer x"></div>');
});

it('renders an option pill as a span with its colour modifier and className', () => {
  render(
    <OptionPill className="x" color="purple">
      Review
    </OptionPill>,
  );

  const pill = screen.getByText('Review');

  expect(pill.tagName).toBe('SPAN');
  expect(pill.className).toBe('fb-option-pill fb-option-pill--purple x');
});
