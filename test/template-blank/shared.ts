import os from 'node:os';
import path from 'node:path';

import { testDatabaseName } from '../__helpers/shared/testPorts.js';

export const filesDir = path.join(os.tmpdir(), testDatabaseName('frogbot-template-blank-files'));
