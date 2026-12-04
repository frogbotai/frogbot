import { createRoot } from 'react-dom/client';

import { Message } from '../../../../packages/ui/src/chat/message';
import { TextPart } from '../../../../packages/ui/src/chat/text-part';

const text = `The proof needs one lemma first.

**Lemma**

Every natural number is either even or odd, and the lemma follows by induction on \`n\`.

\`\`\`lean
theorem even_or_odd (n : Nat) : Even n ∨ Odd n := by
  exact Nat.even_or_odd n
\`\`\`

With that in hand, the main result is short.

**Next steps**

- Prove the base case.
- Prove the step.
  - Split on parity.
- Combine them.

## Why it works

Induction covers every \`n\` because each one is reached from zero.

> A quote that sits between two paragraphs.

1. First, a loose item.

   With a second paragraph.

2. Second item.

The end.`;

createRoot(document.getElementById('root')!).render(
  <div id="g" style={{ maxWidth: 640, padding: 16 }}>
    <Message role="assistant">
      <TextPart part={{ type: 'text', text, state: 'done' }} role="assistant" />
    </Message>
  </div>,
);
