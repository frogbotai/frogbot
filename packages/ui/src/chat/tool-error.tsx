import { isRecord } from '../lib/isRecord.js';

type Problem = { title: string; detail?: string; retryable: boolean };

function problemOf(errorText: string): Problem | undefined {
  const start = errorText.lastIndexOf('\n{');

  if (start < 0) return undefined;

  try {
    const problem: unknown = JSON.parse(errorText.slice(start));

    if (!isRecord(problem) || typeof problem.code !== 'string') return undefined;
    if (typeof problem.title !== 'string') return undefined;

    return {
      title: problem.title,
      ...(typeof problem.detail === 'string' ? { detail: problem.detail } : {}),
      retryable: problem.retryable === true,
    };
  } catch {
    return undefined;
  }
}

/** One line for a failed tool call: what went wrong, without the error code and JSON the model reads. */
export function toolErrorLine(errorText: string): string {
  const problem = problemOf(errorText);

  if (problem) return problem.detail ?? problem.title;

  return errorText.replace(/^internal: /, '');
}

/**
 * A failed tool call in its card: what went wrong, or that trying again may work, with the whole error the model read
 * under Details.
 */
export function ToolError({ errorText }: { errorText: string }) {
  const problem = problemOf(errorText);

  if (!problem) return <p className="fb-tool-error">{toolErrorLine(errorText)}</p>;

  const { detail, retryable, title } = problem;

  return (
    <div className="fb-tool-error">
      <p>{retryable ? `${title} Trying again may work.` : title}</p>
      {!retryable && detail !== undefined && detail !== title && (
        <p className="fb-tool-error__detail">{detail}</p>
      )}
      <details>
        <summary>Details</summary>
        <pre>{errorText}</pre>
      </details>
    </div>
  );
}
