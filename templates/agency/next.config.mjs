import { withFrogBot } from '@frogbotai/next/config';

const nextConfig = {
  // The Dockerfile sets NEXT_OUTPUT=standalone to build a self-contained
  // server (`node server.js`). Local `next build` / `next start` are unaffected.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' } : {}),
  // The seed reads its sample images and files from disk, so a standalone
  // build ships them beside the server.
  outputFileTracingIncludes: {
    '**/*': [
      './src/seed/logos/**',
      './src/seed/covers/**',
      './src/seed/files/**',
    ],
  },
};

export default withFrogBot(nextConfig, { devBundleServerPackages: false });
