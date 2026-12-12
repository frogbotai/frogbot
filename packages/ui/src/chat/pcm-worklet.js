const CHUNK_SECONDS = 0.1;

class PcmProcessor extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();

    this.step = sampleRate / processorOptions.sampleRate;
    this.size = Math.round(processorOptions.sampleRate * CHUNK_SECONDS);
    this.chunk = new DataView(new ArrayBuffer(this.size * 2));
    this.length = 0;
    this.position = 0;
    this.sum = 0;
    this.count = 0;
    this.value = 0;
    this.flushed = false;

    this.port.onmessage = () => {
      this.flushed = true;
      this.send(true);
    };
  }

  process([channels]) {
    if (this.flushed) return false;

    const frames = channels[0]?.length ?? 128;

    for (let frame = 0; frame < frames; frame += 1) {
      let sample = 0;

      for (const channel of channels) sample += channel[frame];

      this.sum += channels.length ? sample / channels.length : 0;
      this.count += 1;
      this.position += 1;

      while (this.position >= this.step) {
        this.position -= this.step;

        if (this.count > 0) {
          this.value = this.sum / this.count;
          this.sum = 0;
          this.count = 0;
        }

        this.write(this.value);
      }
    }

    return true;
  }

  write(value) {
    const sample = Math.max(-1, Math.min(1, value));

    this.chunk.setInt16(this.length * 2, Math.round(sample * (sample < 0 ? 0x8000 : 0x7fff)), true);
    this.length += 1;

    if (this.length === this.size) this.send(false);
  }

  send(last) {
    const bytes = this.chunk.buffer.slice(0, this.length * 2);

    this.length = 0;
    this.port.postMessage({ bytes, last }, [bytes]);
  }
}

registerProcessor('frogbot-pcm', PcmProcessor);
