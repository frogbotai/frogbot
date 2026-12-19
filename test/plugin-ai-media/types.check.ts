import { imageTools } from '@frogbotai/plugin-ai-media';

imageTools({ models: ['test/image'], destination: { collection: 'media' } });
// @ts-expect-error users is not an upload collection
imageTools({ models: ['test/image'], destination: { collection: 'users' } });
// @ts-expect-error a model outside the app's models
imageTools({ models: ['test/nope'] });
