import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ToolPartValue } from '../../../../packages/ui/src/exports/chat-tools';
import { BashToolRender, EditToolRender } from '../../../../packages/ui/src/exports/chat-tools';

function part(toolName: string, values: Record<string, unknown>): ToolPartValue {
  return {
    type: 'dynamic-tool',
    toolName,
    toolCallId: '1',
    state: 'output-available',
    input: {},
    output: {},
    ...values,
  };
}

function open(container: HTMLElement) {
  fireEvent.click(container.querySelector('.fb-tool-card__header') as Element);
}

const subtitle = (container: HTMLElement) =>
  container.querySelector('.fb-tool-card__subtitle')?.textContent;

describe('BashToolRender', () => {
  it('shows the command, then its output as a terminal', () => {
    const { container } = render(
      <BashToolRender
        part={part('bash', {
          input: { command: 'pnpm test' },
          output: { output: 'ok 3 tests\n', exit: 0, truncated: false },
        })}
      />,
    );

    expect(screen.getByText('Ran a command').className).toBe('fb-tool-card__title');
    expect(subtitle(container)).toBe('pnpm test');

    open(container);

    expect(screen.getByTestId('bash-terminal').textContent).toBe('$ pnpm test\nok 3 tests');
    expect(container.querySelector('.fb-coding-card__note')).toBeNull();
  });

  it('names a non-zero exit, a timeout and a kill', () => {
    const cases = [
      [{ exit: 2 }, 'exit 2'],
      [{ timeout: true }, 'timed out'],
      [{ exit: 137, signal: 'SIGKILL' }, 'killed (SIGKILL)'],
    ] as const;

    for (const [end, label] of cases) {
      const { container, unmount } = render(
        <BashToolRender
          part={part('bash', {
            input: { command: 'pnpm build\nsecond line' },
            output: { output: 'error TS2304', truncated: false, ...end },
          })}
        />,
      );

      expect(container.querySelector('[data-status="error"]')).toBeTruthy();
      expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(`Failed: ${label}`);
      expect(subtitle(container)).toBe('pnpm build');

      open(container);

      expect(screen.getByText(`Ended with ${label}.`).className).toContain(
        'fb-coding-card__note--alert',
      );

      unmount();
    }
  });

  it('shows the execution settings and full command before approval', () => {
    render(
      <BashToolRender
        part={part('bash', {
          state: 'approval-requested',
          input: { command: 'pnpm dev', workdir: '/workspace/web', background: true },
          approval: { id: 'a1' },
        })}
      />,
    );

    expect(screen.getByText('/workspace/web · Background · No timeout')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Command and output' }).textContent).toBe(
      '$ pnpm dev',
    );
  });

  it('names the file holding a cut output', () => {
    const { container } = render(
      <BashToolRender
        part={part('bash', {
          input: { command: 'build' },
          output: {
            output: 'first\n… 40000 lines cut …\nlast',
            exit: 1,
            truncated: true,
            outputPath: '/tmp/frogbot/bash/bash-1.log',
          },
        })}
      />,
    );

    open(container);

    expect(
      screen.getByText('Output cut. The full output is in /tmp/frogbot/bash/bash-1.log.'),
    ).toBeTruthy();
  });

  it('shows a background command by its shell id', () => {
    const { container } = render(
      <BashToolRender
        part={part('bash', {
          input: { command: 'pnpm dev', background: true },
          output: { shellId: 'bash-run-1-call-1' },
        })}
      />,
    );

    expect(screen.getByText('Started a background command')).toBeTruthy();
    expect(subtitle(container)).toBe('pnpm dev');

    open(container);

    expect(screen.getByText('Running as shell bash-run-1-call-1.')).toBeTruthy();
  });

  it('spins while running and shows the error when the call fails', () => {
    const { container, unmount } = render(
      <BashToolRender
        part={part('bash', { state: 'input-available', input: { command: 'ls' } })}
      />,
    );

    expect(screen.getByText('Running a command')).toBeTruthy();
    expect(container.querySelector('[data-status="running"]')).toBeTruthy();

    unmount();

    const failed = render(
      <BashToolRender
        part={part('bash', {
          state: 'output-error',
          input: { command: 'ls' },
          errorText: "This chat's VM was deleted.",
        })}
      />,
    );

    expect(failed.container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Failed: Run a command',
    );

    open(failed.container);

    expect(screen.getByText("This chat's VM was deleted.")).toBeTruthy();
  });

  it('has no body, and no chevron, before the command streams in', () => {
    const { container } = render(
      <BashToolRender part={part('bash', { state: 'input-streaming', input: undefined })} />,
    );

    expect(container.querySelector('.fb-tool-card__chevron')).toBeNull();
  });

  it('reads "Run a command", not "Running", while the call waits for a person', () => {
    for (const state of ['approval-requested', 'approval-responded'] as const) {
      const { container, unmount } = render(
        <BashToolRender
          part={part('bash', {
            state,
            input: { command: 'rm -rf build' },
            output: undefined,
            approval: { id: 'a1', ...(state === 'approval-responded' ? { approved: true } : {}) },
          })}
        />,
      );

      expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('Run a command');

      unmount();
    }
  });
});

describe('EditToolRender', () => {
  const lines = (container: HTMLElement) =>
    [...container.querySelectorAll('.fb-coding-card__line')].map((line) => [
      line.className.replace('fb-coding-card__line fb-coding-card__line--', ''),
      line.textContent,
    ]);

  it('shows an edit as removed and added lines, with the shared lines as context', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          input: {
            path: 'src/app.ts',
            oldString: 'function a() {\n  return 1;\n}',
            newString: 'function a() {\n  const b = 2;\n  return b;\n}',
          },
          output: { path: 'src/app.ts', replacements: 1 },
        })}
      />,
    );

    expect(screen.getByText('Edited app.ts').className).toBe('fb-tool-card__title');
    expect(subtitle(container)).toBe('src/app.ts · +2 −1');

    open(container);

    expect(lines(container)).toEqual([
      ['context', '  function a() {\n'],
      ['removed', '-   return 1;\n'],
      ['added', '+   const b = 2;\n'],
      ['added', '+   return b;\n'],
      ['context', '  }\n'],
    ]);
  });

  it('shows an edit that only drops a trailing newline as a removed empty line', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          input: { path: 'a.ts', oldString: 'foo\n', newString: 'foo' },
          output: { path: 'a.ts', replacements: 1 },
        })}
      />,
    );

    expect(subtitle(container)).toBe('−1');

    open(container);

    expect(lines(container)).toEqual([
      ['context', '  foo\n'],
      ['removed', '- \n'],
    ]);
  });

  it('shows a deleted line as one removed line', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          input: { path: 'a.ts', oldString: 'foo\n', newString: '' },
          output: { path: 'a.ts', replacements: 1 },
        })}
      />,
    );

    expect(subtitle(container)).toBe('−1');

    open(container);

    expect(lines(container)).toEqual([['removed', '- foo\n']]);
  });

  it('counts the replacements of a replaceAll', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          input: { path: 'app.ts', oldString: 'foo', newString: 'bar', replaceAll: true },
          output: { path: 'app.ts', replacements: 4 },
        })}
      />,
    );

    expect(subtitle(container)).toBe('+1 −1 · 4 replacements');
  });

  it('distinguishes a new file from the contents of a replacement', () => {
    const { container, unmount } = render(
      <EditToolRender
        part={part('write', {
          input: { path: 'notes/todo.md', content: '# Todo\n\n- ship\n' },
          output: { path: 'notes/todo.md', created: true, bytes: 16 },
        })}
      />,
    );

    expect(screen.getByText('Created todo.md')).toBeTruthy();
    expect(subtitle(container)).toBe('notes/todo.md · +3');

    open(container);

    expect(lines(container)).toEqual([
      ['added', '+ # Todo\n'],
      ['added', '+ \n'],
      ['added', '+ - ship\n'],
    ]);

    unmount();

    render(
      <EditToolRender
        part={part('write', {
          input: { path: 'a.md', content: 'x' },
          output: { path: 'a.md', created: false, bytes: 1 },
        })}
      />,
    );

    expect(screen.getByText('Wrote a.md')).toBeTruthy();
  });

  it('shows a late change immediately on approval, including after streamed input', () => {
    const context = Array.from({ length: 501 }, (_, i) => 'same ' + i).join('\n');
    const input = {
      path: 'src/run.ts',
      oldString: context + '\nretry(0)\n' + context,
      newString: context + '\nretry(3)\n' + context,
      replaceAll: true,
    };

    const { container, rerender } = render(
      <EditToolRender part={part('edit', { input, state: 'input-streaming' })} />,
    );

    rerender(
      <EditToolRender
        part={part('edit', { input, state: 'approval-requested', approval: { id: 'a1' } })}
      />,
    );

    expect(screen.getByTestId('edit-diff').textContent).toContain('- retry(0)\n+ retry(3)');
    expect(lines(container).length).toBeLessThan(15);
    expect(screen.getByText(/every match/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Show all 1004 lines' }));

    expect(lines(container)).toHaveLength(1004);

    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));

    expect(lines(container).length).toBeLessThan(15);
  });

  it('makes both halves of a long change available before approval', () => {
    const oldString = 'old\n'.repeat(420);
    const newString = 'new\n'.repeat(420) + 'last\n';

    render(
      <EditToolRender
        part={part('edit', {
          state: 'approval-requested',
          approval: { id: 'a1' },
          input: { path: 'a.txt', oldString, newString },
        })}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show all 841 lines' }));

    expect(screen.getByTestId('edit-diff').textContent).toContain('- old\n+ new');
    expect(screen.getByTestId('edit-diff').textContent).toContain('+ last');
  });

  it('shows the whole replacement on demand and warns about an overwrite', () => {
    const content = Array.from({ length: 450 }, (_, index) => `line ${index}`).join('\n');

    render(
      <EditToolRender
        part={part('write', {
          state: 'approval-requested',
          input: { path: 'big.txt', content },
          approval: { id: 'a1' },
        })}
      />,
    );

    expect(screen.getByText(/replaces the entire file/i)).toBeTruthy();
    expect(screen.getByTestId('edit-diff').textContent).not.toContain('line 224');

    fireEvent.click(screen.getByRole('button', { name: 'Show all 450 lines' }));

    expect(screen.getByTestId('edit-diff').textContent).toContain('line 224');
    expect(screen.getByTestId('edit-diff').textContent).toContain('line 449');
  });

  it('warns before writing an empty file, even when collapsed', () => {
    const { container } = render(
      <EditToolRender
        part={part('write', {
          state: 'approval-requested',
          input: { path: 'src/a.ts', content: '' },
          approval: { id: 'a1' },
        })}
      />,
    );

    expect(screen.getByText(/existing contents/i)).toBeTruthy();

    open(container);

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toMatch(/empty file/i);
  });

  it('compares CRLF and LF lines as the same line', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          input: { path: 'a.txt', oldString: 'x\r\ny\r\n', newString: 'x\ny2\n' },
          output: { path: 'a.txt', replacements: 1 },
        })}
      />,
    );

    expect(subtitle(container)).toBe('+1 −1');
  });

  it('shows the full file path while the call waits for a person', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          state: 'approval-requested',
          input: { path: '/w/.env', oldString: 'A=1', newString: 'A=2' },
          output: undefined,
          approval: { id: 'a1' },
        })}
      />,
    );

    expect(container.querySelector('[data-part="tool"]')?.getAttribute('data-status')).toBe(
      'awaiting',
    );
    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe('Edit /w/.env');
  });

  it('shows a refused edit with its reason', () => {
    const { container } = render(
      <EditToolRender
        part={part('edit', {
          state: 'output-error',
          input: { path: 'app.ts', oldString: 'missing', newString: 'x' },
          errorText: '`oldString` is not in app.ts.',
        })}
      />,
    );

    expect(container.querySelector('.fb-tool-card__title')?.textContent).toBe(
      'Failed: Edit app.ts',
    );

    open(container);

    expect(screen.getByText('`oldString` is not in app.ts.')).toBeTruthy();
  });
});
