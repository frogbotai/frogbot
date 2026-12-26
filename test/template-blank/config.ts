import { drivePlugin } from '@frogbotai/plugin-drive';
import { sharpTransformer } from '@frogbotai/transformer-sharp';

import { Files } from '../../templates/blank/src/collections/Files.js';
import { Users } from '../../templates/blank/src/collections/Users.js';
import { buildTestConfig } from '../__helpers/shared/buildTestConfig.js';
import { filesDir } from './shared.js';

export default await buildTestConfig({
  collections: [Users, { ...Files, upload: { adminThumbnail: 'thumbnail', staticDir: filesDir } }],
  plugins: [drivePlugin()],
  upload: {
    transformers: [
      sharpTransformer({
        collections: {
          files: {
            variants: [{ name: 'thumbnail', width: 480, formatOptions: { format: 'webp' } }],
          },
        },
      }),
    ],
  },
});
