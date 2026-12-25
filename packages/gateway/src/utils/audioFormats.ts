/** Media types for the audio formats OpenAI's `input_audio` parts take. */
export const AUDIO_FORMAT_MIME: Record<string, string> = {
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  opus: 'audio/opus',
  pcm16: 'audio/l16',
};
