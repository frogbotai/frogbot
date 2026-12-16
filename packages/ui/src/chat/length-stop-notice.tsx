import type { UIMessage } from 'ai';

import { Alert, AlertDescription } from '../components/alert.js';

/** Whether a reply stopped because it reached the model's output limit. */
export function stoppedOnLength(message: UIMessage): boolean {
  const metadata = message.metadata as { finishReason?: unknown } | undefined;

  return message.role === 'assistant' && metadata?.finishReason === 'length';
}

export function LengthStopNotice() {
  return (
    <Alert className="fb-chat__length-stop">
      <AlertDescription>This reply stopped at the model&apos;s length limit.</AlertDescription>
    </Alert>
  );
}
