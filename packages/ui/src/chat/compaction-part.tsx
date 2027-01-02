import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/collapsible.js';
import { GlowSpinner } from '../components/glow-spinner.js';
import { HorizontalSeparatorWithText } from '../components/separator.js';
import ChevronDownIcon from '../icons/icons/ChevronDownIcon.js';
import { DataPartJson, type DataPartValue } from './data-part.js';
import { Markdown } from './markdown.js';

export type CompactionPartData = {
  status: 'running' | 'completed' | 'failed';
  reason: 'auto' | 'manual';
  summary?: string;
  error?: string;
  tokens?: { input: number; output: number };
};

const STATUSES = new Set(['running', 'completed', 'failed']);
const REASONS = new Set(['auto', 'manual']);

function isCompactionPartData(data: unknown): data is CompactionPartData {
  if (typeof data !== 'object' || data === null) return false;

  const { error, reason, status, summary, tokens } = data as Record<string, unknown>;

  return (
    typeof status === 'string' &&
    STATUSES.has(status) &&
    typeof reason === 'string' &&
    REASONS.has(reason) &&
    (summary === undefined || typeof summary === 'string') &&
    (error === undefined || typeof error === 'string') &&
    (tokens === undefined ||
      (typeof tokens === 'object' &&
        tokens !== null &&
        typeof (tokens as Record<string, unknown>).input === 'number' &&
        typeof (tokens as Record<string, unknown>).output === 'number'))
  );
}

function usage(tokens: CompactionPartData['tokens']) {
  if (!tokens || tokens.input + tokens.output <= 0) return undefined;

  const compact = new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });

  return `${compact.format(tokens.input)} in · ${compact.format(tokens.output)} out`;
}

export function CompactionPart({ part }: { part: DataPartValue }) {
  if (!isCompactionPartData(part.data)) return <DataPartJson part={part} />;

  const { error, status, summary, tokens } = part.data;
  const counts = status === 'completed' ? usage(tokens) : undefined;
  const details = status === 'completed' && (summary?.trim() || counts);

  return (
    <div data-part="compaction" data-state={status} className="fb-compaction">
      {details ? (
        <Collapsible>
          <HorizontalSeparatorWithText className="fb-compaction__divider">
            <CollapsibleTrigger className="fb-compaction__toggle">
              Chat compacted
              <ChevronDownIcon className="fb-compaction__chevron" aria-hidden />
            </CollapsibleTrigger>
          </HorizontalSeparatorWithText>
          <CollapsibleContent className="fb-compaction__summary">
            {summary?.trim() && <Markdown>{summary}</Markdown>}
            {counts && <div className="fb-compaction__usage">{counts}</div>}
          </CollapsibleContent>
        </Collapsible>
      ) : (
        <HorizontalSeparatorWithText className="fb-compaction__divider">
          {status === 'running' ? (
            <span role="status" className="fb-compaction__running">
              <GlowSpinner size={14} />
              Compacting…
            </span>
          ) : status === 'failed' ? (
            'Compaction failed'
          ) : (
            'Chat compacted'
          )}
        </HorizontalSeparatorWithText>
      )}
      {status === 'failed' && error && <p className="fb-compaction__error">{error}</p>}
    </div>
  );
}
