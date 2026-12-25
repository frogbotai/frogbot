import { type CsvParseProps, readCsv } from './csv-parse.js';

self.onmessage = (event: MessageEvent<CsvParseProps>) => {
  readCsv(event.data, (rows) => self.postMessage(rows));
};
