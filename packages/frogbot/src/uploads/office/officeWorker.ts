import { parentPort, workerData } from 'worker_threads';

import { readOffice } from './officeRead.js';

const result = await readOffice(workerData);

try {
  parentPort?.postMessage(result);
} catch {
  parentPort?.postMessage({ error: 'invalid' });
}
