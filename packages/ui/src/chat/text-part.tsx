import type { TextUIPart } from 'ai';

import { AnswerLinks } from './linked-records.js';
import { Markdown } from './markdown.js';
import { useLive, usePacedText } from './use-paced-text.js';

export function TextPart({
  part,
  role,
}: {
  part: TextUIPart;
  role?: 'user' | 'assistant' | 'system';
}) {
  const live = useLive(part.state);
  const text = usePacedText(part.text, live);

  return (
    <div data-part="text" data-state={part.state}>
      <AnswerLinks>
        <Markdown role={role}>{text}</Markdown>
      </AnswerLinks>
    </div>
  );
}
