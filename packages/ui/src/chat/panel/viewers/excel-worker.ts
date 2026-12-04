import { readWorkbook } from './excel-read.js';

self.onmessage = (event: MessageEvent<{ buffer: ArrayBuffer; limit: number }>) => {
  void readWorkbook(event.data.buffer, event.data.limit).then((result) => self.postMessage(result));
};
