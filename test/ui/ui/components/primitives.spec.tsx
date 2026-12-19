import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Tooltip,
} from '../../../../packages/ui/src/index';

describe('primitives', () => {
  it('renders basic controls and surfaces', () => {
    render(
      <>
        <Button>Send</Button>
        <Input aria-label="Message" />
        <Card>Card</Card>
        <Skeleton data-testid="skeleton" />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Send' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeTruthy();
    expect(screen.getByText('Card')).toBeTruthy();
    expect(screen.getByTestId('skeleton')).toBeTruthy();
  });

  it('exposes every button variant', () => {
    const variants = {
      default: 'fb-button--default',
      destructive: 'fb-button--destructive',
      outline: 'fb-button--outline',
      secondary: 'fb-button--secondary',
      ghost: 'fb-button--ghost',
      link: 'fb-button--link',
    } as const;

    for (const variant of Object.keys(variants) as Array<keyof typeof variants>) {
      const { unmount } = render(<Button variant={variant}>{variant}</Button>);

      expect(screen.getByRole('button').className).toContain(variants[variant]);

      unmount();
    }
  });

  it('opens tooltips from keyboard focus', async () => {
    const user = userEvent.setup();

    render(
      <Tooltip delay={0} label="Details">
        <button type="button">Help</button>
      </Tooltip>,
    );

    await user.tab();

    expect((await screen.findByRole('tooltip')).textContent).toContain('Details');
  });

  it('keeps a fallbackSide tooltip centered, moving it to that side when it cannot center above', async () => {
    const user = userEvent.setup();
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(28);

    render(
      <>
        <Tooltip delay={0} fallbackSide="right" label="At the edge">
          <button type="button">Edge</button>
        </Tooltip>
        <Tooltip delay={0} fallbackSide="right" label="In the middle">
          <button type="button">Middle</button>
        </Tooltip>
      </>,
    );

    const place = (name: string, left: number) =>
      vi
        .spyOn(screen.getByRole('button', { name }), 'getBoundingClientRect')
        .mockReturnValue(DOMRect.fromRect({ x: left, y: 400, width: 28, height: 28 }));

    place('Edge', 20);
    place('Middle', 500);

    await user.hover(screen.getByRole('button', { name: 'Edge' }));

    await waitFor(() =>
      expect(document.querySelector('.fb-tooltip')?.getAttribute('data-side')).toBe('right'),
    );

    await user.unhover(screen.getByRole('button', { name: 'Edge' }));
    await user.hover(screen.getByRole('button', { name: 'Middle' }));

    await waitFor(() =>
      expect(
        [...document.querySelectorAll('.fb-tooltip')].map((node) => [
          node.textContent,
          node.getAttribute('data-side'),
        ]),
      ).toContainEqual(['In the middle', 'top']),
    );

    width.mockRestore();
    height.mockRestore();
  });

  it('toggles disabled without switching between controlled and uncontrolled', async () => {
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tooltip = (disabled: boolean) => (
      <Tooltip delay={0} disabled={disabled} label="Details">
        <button type="button">Help</button>
      </Tooltip>
    );

    const { rerender } = render(tooltip(true));

    await user.tab();

    expect(screen.queryByRole('tooltip')).toBeNull();

    rerender(tooltip(false));

    expect(screen.queryByRole('tooltip')).toBeNull();

    await user.tab();
    await user.tab({ shift: true });

    expect((await screen.findByRole('tooltip')).textContent).toContain('Details');

    rerender(tooltip(true));

    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(warn).not.toHaveBeenCalled();

    warn.mockRestore();
  });

  it('supports dropdown keyboard focus and Escape', async () => {
    const user = userEvent.setup();

    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>First</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole('button', { name: 'Menu' }));

    expect(screen.getByRole('menu')).toBeTruthy();

    await user.keyboard('{ArrowDown}');

    expect(document.activeElement).toBe(screen.getByRole('menuitem'));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menu' }));
  });

  it('selects an item with the keyboard', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(
      <Select onValueChange={onValueChange}>
        <SelectTrigger aria-label="Choice">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
          <SelectItem value="two">Two</SelectItem>
        </SelectContent>
      </Select>,
    );

    screen.getByRole('combobox').focus();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    await user.keyboard('{ArrowDown}{Enter}');

    expect(onValueChange).toHaveBeenCalled();
  });
});
