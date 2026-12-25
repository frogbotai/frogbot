import { realtime } from './config.js';

/** Plays OpenAI's realtime transcription socket, as `realtime.mode` says. */
export class FakeRealtimeSocket {
  bufferedAmount = 0;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  private answered = false;

  constructor() {
    setTimeout(() => this.onopen?.(), 0);
  }

  private reply(message: unknown) {
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(message) }), 0);
  }

  send(raw: string) {
    const message = JSON.parse(raw) as { type: string; audio?: string; session?: unknown };

    if (message.type === 'session.update') realtime.sessions.push(message.session);

    if (message.type === 'input_audio_buffer.append') {
      realtime.audioBytes += Buffer.from(message.audio ?? '', 'base64').byteLength;

      if (realtime.mode === 'fail') {
        this.reply({ type: 'error', error: { message: 'sk-secret vendor detail' } });
      } else if (realtime.mode === 'answer' && !this.answered) {
        this.answered = true;

        this.reply({
          type: 'conversation.item.input_audio_transcription.delta',
          item_id: 'item_1',
          delta: ' Hello',
        });
      }
    }

    if (message.type === 'input_audio_buffer.commit' && realtime.mode !== 'stuck') {
      this.reply({
        type: 'conversation.item.input_audio_transcription.completed',
        item_id: 'item_1',
        transcript: realtime.mode === 'silent' ? '' : 'Hello there',
      });
    }
  }

  close() {
    realtime.closed += 1;
    this.readyState = 3;
  }
}
