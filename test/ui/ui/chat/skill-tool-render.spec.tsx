import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ToolPartValue } from '../../../../packages/ui/src/exports/chat-tools';
import { SkillToolRender } from '../../../../packages/ui/src/exports/chat-tools';

const SKILL = '# Deploy\n\nRun the **checklist** before shipping.';

function part(values: Record<string, unknown>): ToolPartValue {
  return {
    type: 'dynamic-tool',
    toolName: 'load_skill',
    toolCallId: '1',
    state: 'output-available',
    input: { skill: 'deploy' },
    output: SKILL,
    ...values,
  };
}

function header(container: HTMLElement) {
  return container.querySelector('.fb-tool-card__header');
}

describe('SkillToolRender', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['load_skill', 'input-available', { skill: 'deploy' }, 'Loading skill'],
    ['load_skill', 'output-available', { skill: 'deploy' }, 'Loaded skill'],
    [
      'load_skill_resource',
      'input-available',
      { skill: 'deploy', path: 'run.sh' },
      'Reading run.sh',
    ],
    ['load_skill_resource', 'output-available', { skill: 'deploy', path: 'run.sh' }, 'Read run.sh'],
    ['other_tool', 'output-available', { skill: 'deploy' }, 'other_tool'],
  ])('titles %s in %s', (toolName, state, input, title) => {
    render(<SkillToolRender part={part({ toolName, state, input })} />);

    expect(screen.getByText(title).className).toBe('fb-tool-card__title');
    expect(screen.getByText('deploy').className).toBe('fb-tool-card__subtitle');
  });

  it('reads the tool name from a static tool part', () => {
    render(
      <SkillToolRender
        part={{
          type: 'tool-load_skill',
          toolCallId: '1',
          state: 'output-available',
          input: { skill: 'deploy' },
          output: SKILL,
        }}
      />,
    );

    expect(screen.getByText('Loaded skill')).toBeTruthy();
  });

  it('uses the book icon and shows the output as collapsed markdown', () => {
    const { container } = render(<SkillToolRender part={part({})} />);

    expect(container.querySelector('.lucide-book-open-icon')).toBeTruthy();

    fireEvent.click(header(container) as Element);

    expect(screen.getByRole('heading', { name: 'Deploy' })).toBeTruthy();
    expect(screen.getByText('checklist').tagName).toBe('STRONG');
    expect(container.querySelector('pre')).toBeNull();
    expect(container.querySelector('.fb-read-more__text--clamped')).toBeTruthy();
  });

  it('expands and collapses long output', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(500);

    const { container } = render(<SkillToolRender part={part({})} />);

    fireEvent.click(header(container) as Element);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

    expect(container.querySelector('.fb-read-more__text--clamped')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));

    expect(container.querySelector('.fb-read-more__text--clamped')).toBeTruthy();
  });

  it('shows the error message without its code on a failed load', () => {
    const { container } = render(
      <SkillToolRender
        part={part({
          state: 'output-error',
          input: { skill: 'deplyo' },
          output: undefined,
          errorText: "internal: Skill 'deplyo' not found. Available skills: deploy, review.",
        })}
      />,
    );

    expect(container.querySelector('[data-status="error"]')).toBeTruthy();
    expect(header(container)?.textContent).toContain('Failed: Load skill');

    fireEvent.click(header(container) as Element);

    expect(
      screen.getByText("Skill 'deplyo' not found. Available skills: deploy, review."),
    ).toBeTruthy();
  });

  it('shows only what went wrong of a coded error', () => {
    const { container } = render(
      <SkillToolRender
        part={part({
          state: 'output-error',
          output: undefined,
          errorText: `auth.forbidden: Not allowed.\n${JSON.stringify({
            code: 'auth.forbidden',
            title: 'You are not allowed to do that.',
            detail: 'Not allowed.',
          })}`,
        })}
      />,
    );

    fireEvent.click(header(container) as Element);

    expect(container.querySelector('.fb-skill-tool__error')?.textContent).toBe('Not allowed.');
  });

  it('keeps every line of an internal error', () => {
    const { container } = render(
      <SkillToolRender
        part={part({
          state: 'output-error',
          input: { skill: 'de\nploy' },
          output: undefined,
          errorText: "internal: Skill 'de\nploy' not found. Available skills: deploy, review.",
        })}
      />,
    );

    fireEvent.click(header(container) as Element);

    expect(container.querySelector('.fb-skill-tool__error')?.textContent).toBe(
      "Skill 'de\nploy' not found. Available skills: deploy, review.",
    );
  });

  it('keeps every line of an error with no code', () => {
    const { container } = render(
      <SkillToolRender
        part={part({
          state: 'output-error',
          output: undefined,
          errorText: 'First line.\nSecond line.',
        })}
      />,
    );

    fireEvent.click(header(container) as Element);

    expect(container.querySelector('.fb-skill-tool__error')?.textContent).toBe(
      'First line.\nSecond line.',
    );
  });

  it('does not say a skipped resource load was read', () => {
    const { container } = render(
      <SkillToolRender
        part={part({
          toolName: 'load_skill_resource',
          input: { skill: 'deploy', path: 'run.sh' },
          output: { skipped: true, reason: 'Not run: this step asked the user.' },
        })}
      />,
    );

    expect(screen.queryByText('Read run.sh')).toBeNull();
    expect(screen.getByText('Load run.sh')).toBeTruthy();

    fireEvent.click(header(container) as Element);

    expect(screen.getByText('Not run: this step asked the user.')).toBeTruthy();
  });

  it('says why a skipped load did not run instead of calling it loaded', () => {
    const { container } = render(
      <SkillToolRender
        part={part({ output: { skipped: true, reason: 'Not run: this step asked the user.' } })}
      />,
    );

    expect(screen.getByText('Load skill')).toBeTruthy();

    fireEvent.click(header(container) as Element);

    expect(screen.getByText('Not run: this step asked the user.')).toBeTruthy();
  });

  it('shows no body while running', () => {
    const { container } = render(
      <SkillToolRender part={part({ state: 'input-available', output: undefined })} />,
    );

    expect(container.querySelector('[data-status="running"]')).toBeTruthy();
    expect(container.querySelector('.fb-tool-card__chevron')).toBeNull();
  });
});
