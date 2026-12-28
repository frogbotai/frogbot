import { s3Storage as _s3Storage } from '@payloadcms/storage-s3';
import type { StorageAdapter } from 'frogbot';
import type { StorageAdapterOptions } from 'frogbot/internal';
import { storageAdapter } from 'frogbot/internal';

type PayloadS3StorageOptions = Parameters<typeof _s3Storage>[0];

export type S3StorageOptions = StorageAdapterOptions<PayloadS3StorageOptions>;

const agent = { keepAlive: true, maxSockets: 100 };

const requestHandler = {
  connectionTimeout: 5_000,
  httpAgent: agent,
  httpsAgent: agent,
  socketTimeout: 30_000,
};

export const s3Storage = (options: S3StorageOptions): StorageAdapter =>
  storageAdapter<PayloadS3StorageOptions>({
    options: { ...options, config: { requestHandler, ...options.config } },
    adapter: _s3Storage,
  });
