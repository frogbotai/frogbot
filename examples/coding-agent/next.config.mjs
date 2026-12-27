import { withFrogBot } from '@frogbotai/next/config';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The preview of a VM's app ends in a slash, so the app's relative URLs stay inside the preview.
  skipTrailingSlashRedirect: true,
};

export default withFrogBot(nextConfig);
