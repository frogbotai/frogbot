import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ToolPartValue } from '../../../../packages/ui/src/exports/chat-tools';
import { QuestionToolRender } from '../../../../packages/ui/src/exports/chat-tools';
import {
  Button,
  buttonVariants,
  CommandMenu,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../packages/ui/src/index';

const slideClasses = (element: Element) =>
  [...element.classList].filter((name) => name.startsWith('fb-slide-'));

describe('slide defaults', () => {
  it('slides a Button up unless it is a link or names another direction', () => {
    render(
      <>
        <Button>Save</Button>
        <Button variant="link">Docs</Button>
        <Button slide="left" variant="ghost">
          Back
        </Button>
        <Button size="icon" slide="none">
          Still
        </Button>
        <Button slide="up" variant="link">
          Lifted link
        </Button>
      </>,
    );

    expect(slideClasses(screen.getByRole('button', { name: 'Save' }))).toEqual(['fb-slide-up-1']);
    expect(slideClasses(screen.getByRole('button', { name: 'Docs' }))).toEqual([]);
    expect(slideClasses(screen.getByRole('button', { name: 'Back' }))).toEqual(['fb-slide-left-1']);
    expect(slideClasses(screen.getByRole('button', { name: 'Still' }))).toEqual([]);
    expect(slideClasses(screen.getByRole('button', { name: 'Lifted link' }))).toEqual([
      'fb-slide-up-1',
    ]);
  });

  it('lets a className direction replace the default up, so the two never fight', () => {
    render(
      <>
        <Button className="fb-slide-left-1">Back</Button>
        <Button className="fb-slide-none">Still</Button>
      </>,
    );

    expect(slideClasses(screen.getByRole('button', { name: 'Back' }))).toEqual(['fb-slide-left-1']);
    expect(slideClasses(screen.getByRole('button', { name: 'Still' }))).toEqual(['fb-slide-none']);
  });

  it('gives asChild links the same class through buttonVariants', () => {
    expect(buttonVariants({ variant: 'outline' })).toContain(' fb-slide-up-1');
    expect(buttonVariants({ slide: 'right' })).toContain(' fb-slide-right-1');
    expect(buttonVariants({ variant: 'link' })).not.toContain('fb-slide-');
  });

  it('slides dropdown menu items right, and not with slide="none"', () => {
    render(
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuItem>Rename</DropdownMenuItem>
          <DropdownMenuItem slide="none">Pinned</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    expect(slideClasses(screen.getByRole('menuitem', { name: 'Rename' }))).toEqual([
      'fb-slide-right-1',
    ]);
    expect(slideClasses(screen.getByRole('menuitem', { name: 'Pinned' }))).toEqual([]);
  });

  it('slides context menu items right', async () => {
    render(
      <ContextMenu>
        <ContextMenuTrigger>Target</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>Open</ContextMenuItem>
          <ContextMenuItem slide="left">Back</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );

    fireEvent.contextMenu(screen.getByText('Target'));

    expect(slideClasses(await screen.findByRole('menuitem', { name: 'Open' }))).toEqual([
      'fb-slide-right-1',
    ]);
    expect(slideClasses(screen.getByRole('menuitem', { name: 'Back' }))).toEqual([
      'fb-slide-left-1',
    ]);
  });

  it('slides select items right', () => {
    render(
      <Select defaultOpen>
        <SelectTrigger>
          <SelectValue placeholder="Pick" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
          <SelectItem slide="none" value="two">
            Two
          </SelectItem>
        </SelectContent>
      </Select>,
    );

    expect(slideClasses(screen.getByRole('option', { name: 'One' }))).toEqual(['fb-slide-right-1']);
    expect(slideClasses(screen.getByRole('option', { name: 'Two' }))).toEqual([]);
  });

  it('slides command rows right, and not with slide="none"', () => {
    render(
      <CommandMenu
        groups={[
          {
            id: 'g',
            items: [
              { id: 'open', label: 'Open' },
              { id: 'still', label: 'Still', slide: 'none' },
            ],
          },
        ]}
        label="Commands"
        value=""
        onSelect={vi.fn()}
        onValueChange={vi.fn()}
      />,
    );

    expect(slideClasses(screen.getByRole('option', { name: 'Open' }))).toEqual([
      'fb-slide-right-1',
    ]);
    expect(slideClasses(screen.getByRole('option', { name: 'Still' }))).toEqual([]);
  });

  it('slides single-choice question options right, and keeps radio options still', () => {
    const question = (header: string, labels: string[]) => ({
      header,
      question: `${header}?`,
      options: labels.map((label) => ({ label })),
      custom: false,
    });

    const part = (id: string, questions: ReturnType<typeof question>[]) =>
      ({
        type: 'dynamic-tool',
        toolName: 'question',
        toolCallId: id,
        state: 'input-available',
        input: { questions },
      }) as Extract<ToolPartValue, { type: 'dynamic-tool' }>;

    const pending = () => new Promise<void>(() => undefined);

    render(
      <>
        <QuestionToolRender
          part={part('instant', [question('Target', ['Staging', 'Production'])])}
          addToolOutput={vi.fn(pending)}
          dismiss={vi.fn()}
        />
        <QuestionToolRender
          part={part('steps', [question('Region', ['East', 'West']), question('Size', ['S', 'L'])])}
          addToolOutput={vi.fn(pending)}
          dismiss={vi.fn()}
        />
      </>,
    );

    const staging = screen.getByRole('button', { name: /Staging/ });

    expect(staging.hasAttribute('role')).toBe(false);
    expect(slideClasses(staging)).toEqual(['fb-slide-right-1']);
    expect(slideClasses(screen.getByRole('radio', { name: /East/ }))).toEqual([]);
  });
});

describe('Payload button selectors', () => {
  const root = resolve('packages/ui/src');
  const utilities = readFileSync(join(root, 'utilities.css'), 'utf8');
  const reducedAt = utilities.indexOf('prefers-reduced-motion: reduce');
  const rules = [...utilities.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    ({ 1: prelude, 2: body, index }) => ({ at: index, body, prelude }),
  );

  const payload = (rule: { prelude: string }) =>
    [...rule.prelude.matchAll(/:where\(([^()]*)\)/g)].flatMap(([, list]) =>
      list
        .split(',')
        .map((selector) => selector.trim())
        .filter((selector) => selector.startsWith('.') && !selector.startsWith('.fb-slide-')),
    );

  const where = (test: (rule: { at: number; body: string; prelude: string }) => boolean) =>
    rules.filter(test).flatMap(payload);

  const transition = where(({ body }) => /\btransition:/.test(body));
  const hover = where(({ at, body }) => at < reducedAt && /transform: translate/.test(body));
  const reducedMotion = where(({ at }) => at > reducedAt);
  const anchored = where(({ body }) => /position: relative/.test(body));
  const hitArea = where(
    ({ at, body, prelude }) =>
      at < reducedAt && prelude.includes('::after') && /content:/.test(body),
  );

  const reach = where(
    ({ body, prelude }) => prelude.includes('::after') && /inset-(?:block|inline)-/.test(body),
  );

  const stillOnPurpose = [
    '.form-submit .btn',
    '.view-controls .list-controls__actions .btn',
    '.view-controls .fb-tool.btn',
    '.view-controls__toolbar :is(.btn, .fb-button)',
    '.fb-phone-tools__create .btn',
  ];

  it('gives every listed control a transition, one direction and a reduced-motion reset', () => {
    expect(transition.length).toBeGreaterThan(0);
    expect([...hover].sort()).toEqual([...transition].sort());
    expect(new Set(hover).size).toBe(hover.length);
    expect([...reducedMotion].sort()).toEqual([...transition].sort());
  });

  it('keeps the hit area of every listed control where it was while it slides', () => {
    expect([...anchored].sort()).toEqual([...transition].sort());
    expect([...hitArea].sort()).toEqual([...transition].sort());
    expect([...reach].sort()).toEqual([...transition].sort());
  });

  it('lists every placed .btn that FrogBot styles, or marks it as staying still', () => {
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.css') && file !== 'utilities.css',
    );

    const selectors = files.flatMap((file) =>
      [
        ...readFileSync(join(root, file), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .matchAll(/([^{};]+)\{/g),
      ]
        .flatMap(([, prelude]) => prelude.split(/,(?![^()]*\))/))
        .map((selector) => selector.trim())
        .filter(
          (selector) => /\.btn(?![\w-])/.test(selector) && !/^(?:@|\.btn(?![\w-]))/.test(selector),
        ),
    );

    expect(selectors.length).toBeGreaterThan(0);

    for (const selector of selectors) {
      expect(
        [...transition, ...stillOnPurpose].some((listed) => selector.includes(listed)),
        `${selector} is not in a :where() list in utilities.css or in stillOnPurpose`,
      ).toBe(true);
    }
  });
});

describe('slide transitions', () => {
  const root = resolve('packages/ui/src');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
  const read = (file: string) => readFileSync(join(root, file), 'utf8');

  it('keeps transform in the transition of every class that slides', () => {
    const slid = new Set(
      files
        .filter((file) => file.endsWith('.tsx'))
        .flatMap((file) => [
          ...read(file).matchAll(/["'`]([^"'`]*fb-slide-(?:up|right|left|down)-\d[^"'`]*)["'`]/g),
        ])
        .flatMap(([, value]) => value.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/))
        .filter(
          (name) => /^(?:fb|frog|frogbot)-[\w-]+$/.test(name) && !name.startsWith('fb-slide-'),
        ),
    );

    const rules = files
      .filter((file) => file.endsWith('.css') && file !== 'utilities.css')
      .flatMap((file) => [
        ...read(file)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .matchAll(/([^{};]+)\{([^{}]*)\}/g),
      ])
      .filter(
        ([, , body]) =>
          /\btransition(?:-property)?\s*:/.test(body) &&
          !/\btransition(?:-property)?\s*:[^;]*\b(?:transform|all|none)\b/.test(body),
      );

    const dropped = rules.flatMap(([, prelude]) =>
      prelude
        .split(',')
        .map((selector) => selector.trim())
        .filter((selector) => slid.has(selector.replace(/^\./, ''))),
    );

    expect(slid.size).toBeGreaterThan(10);
    expect(
      dropped,
      'these rules replace the slide transition; add transform 200ms ease-out',
    ).toEqual([]);
  });
});
