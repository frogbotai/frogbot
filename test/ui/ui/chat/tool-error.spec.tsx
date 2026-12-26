import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ToolPart } from '../../../../packages/ui/src/chat/tool-part';
import type { ToolPartValue } from '../../../../packages/ui/src/exports/chat-tools';
import {
  BashToolRender,
  SkillToolRender,
  WebSearchToolRender,
} from '../../../../packages/ui/src/exports/chat-tools';

const busy = {
  type: 'https://docs.frogbot.ai/errors#vm.busy',
  code: 'vm.busy',
  title: 'The VM is still stopping or starting.',
  status: 409,
  detail: 'smolvm 500 INTERNAL_ERROR: another launch still owns this machine',
  hint: 'Try again in a few seconds.',
  retryable: true,
};

const missing = {
  type: 'https://docs.frogbot.ai/errors#vm.not-found',
  code: 'vm.not-found',
  title: 'The VM or the path in it was not found.',
  status: 404,
  detail: "Nothing is at '/workspace/a.ts'.",
  retryable: false,
};

const replaced = {
  type: 'https://docs.frogbot.ai/errors#vm.replaced',
  code: 'vm.replaced',
  title: "This chat's VM is gone, with every file that wasn't pushed. A new VM took its place.",
  status: 409,
  detail: "The old VM no longer exists. This call didn't run.",
  retryable: false,
};

const textOf = (problem: { code: string; detail: string }) =>
  `${problem.code}: ${problem.detail}\n${JSON.stringify(problem)}`;

function failed(toolName: string, input: unknown, errorText: string): ToolPartValue {
  return {
    type: 'dynamic-tool',
    toolName,
    toolCallId: '1',
    state: 'output-error',
    input,
    errorText,
  };
}

function shown(container: HTMLElement) {
  fireEvent.click(container.querySelector('.fb-tool-card__header') as Element);

  const body = container.querySelector('.fb-tool-card__body') as HTMLElement;
  const details = body.querySelector('details');
  const technical = details?.querySelector('pre')?.textContent;

  details?.remove();

  return { text: body.textContent, technical };
}

describe('a failed tool call', () => {
  it.each(['read', 'bash'])('says files are gone without opening the %s card', (tool) => {
    render(
      <ToolPart
        part={failed(tool, { command: 'pwd' }, textOf(replaced))}
        renderers={[{ kind: 'bash', render: BashToolRender }]}
      />,
    );

    expect(screen.getByRole('button', { expanded: false })).toBeTruthy();
    expect(screen.getByText(replaced.title)).toBeTruthy();
  });

  it('says files are gone under a card the app draws itself', () => {
    render(
      <ToolPart
        part={failed('bash', { command: 'pwd' }, textOf(replaced))}
        renderers={[{ kind: 'bash', render: () => <p>My own card</p> }]}
      />,
    );

    expect(screen.getByText('My own card')).toBeTruthy();
    expect(screen.getByText(replaced.title)).toBeTruthy();
  });

  it('says files are gone once when its card is open', () => {
    const { container } = render(
      <ToolPart part={failed('read', { path: 'a.ts' }, textOf(replaced))} renderers={[]} />,
    );

    expect(shown(container).text).toContain("This call didn't run.");
    expect(screen.getAllByText(replaced.title)).toHaveLength(1);
  });

  it('says what happened and that trying again helps, with the raw error only under Details', () => {
    const { container } = render(
      <ToolPart part={failed('read', { path: '/workspace/a.ts' }, textOf(busy))} renderers={[]} />,
    );

    const { technical, text } = shown(container);

    expect(text).toMatch(/^The VM is still stopping or starting\. Trying again may work\./);
    expect(text).not.toContain('INTERNAL_ERROR');
    expect(text).not.toContain('{"');
    expect(technical).toBe(textOf(busy));
  });

  it('names the problem of an error that trying again would not fix', () => {
    const { container } = render(
      <ToolPart
        part={failed('read', { path: '/workspace/a.ts' }, textOf(missing))}
        renderers={[]}
      />,
    );

    const { text } = shown(container);

    expect(text).toMatch(/^The VM or the path in it was not found\./);
    expect(text).toContain("Nothing is at '/workspace/a.ts'.");
    expect(text).not.toContain('Trying again');
  });

  it('reads the same in the terminal card', () => {
    const { container } = render(
      <BashToolRender part={failed('bash', { command: 'ls' }, textOf(busy))} />,
    );

    const { technical, text } = shown(container);

    expect(text).toContain('The VM is still stopping or starting. Trying again may work.');
    expect(text).not.toContain('{"');
    expect(technical).toBe(textOf(busy));
  });

  it('reads an error whose own text holds JSON', () => {
    const output = {
      ...missing,
      detail: 'The setup step exited with code 1:\n{\n  "error": "no lockfile"\n}',
    };

    const { container } = render(<ToolPart part={failed('read', {}, textOf(output))} />);
    const { technical, text } = shown(container);

    expect(text).toMatch(/^The VM or the path in it was not found\./);
    expect(text).toContain('"error": "no lockfile"');
    expect(text).not.toContain('"code"');
    expect(technical).toBe(textOf(output));
  });

  it('keeps an error with no code as it is, with nothing more to open', () => {
    const { container } = render(
      <ToolPart part={failed('read', {}, 'internal: The disk is full.')} renderers={[]} />,
    );

    const { technical, text } = shown(container);

    expect(text).toMatch(/^The disk is full\./);
    expect(technical).toBeUndefined();
  });

  it.each([
    ['load_skill', SkillToolRender, { skill: 'deploys' }],
    ['web_search', WebSearchToolRender, { query: 'frogs' }],
  ] as const)('shows one line in the %s card', (name, Render, input) => {
    render(<Render part={failed(name, input, textOf(missing))} />);
    fireEvent.click(document.querySelector('.fb-tool-card__header') as Element);

    expect(screen.getByText("Nothing is at '/workspace/a.ts'.")).toBeTruthy();
  });
});
