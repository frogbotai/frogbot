import { type OfficeRequest, readOffice, transferables } from './office-read.js';

self.onmessage = (event: MessageEvent<OfficeRequest>) => {
  void readOffice(event.data).then((result) =>
    self.postMessage(result, { transfer: transferables(result) }),
  );
};
