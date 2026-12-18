import { AwsV4Signer } from 'aws4fetch';

/** AWS credentials Amazon Transcribe signs its stream with. */
export type TranscribeCredentials = {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
};

export type TranscribeStreamQuery = {
  region: string;
  languageCode: string;
  sampleRate: number;
  vocabularyName?: string;
};

const EXPIRES_SECONDS = 300;

const PARTITION_DNS_SUFFIXES: [prefix: string, suffix: string][] = [
  ['cn-', 'amazonaws.com.cn'],
  ['us-iso-', 'c2s.ic.gov'],
  ['us-isob-', 'sc2s.sgov.gov'],
  ['eu-isoe-', 'cloud.adc-e.uk'],
  ['us-isof-', 'csp.hci.ic.gov'],
  ['eusc-', 'amazonaws.eu'],
];

/** Whether `region` is one DNS label, as the Bedrock SDK requires before it builds a host. */
export function isTranscribeRegion(region: string): boolean {
  return /^[a-z0-9-]+$/i.test(region);
}

/** The stream's endpoint, unsigned, on the region's partition domain as the Bedrock SDK picks it. */
export function transcribeEndpoint(region: string): URL {
  const suffix =
    PARTITION_DNS_SUFFIXES.find(([prefix]) => region.startsWith(prefix))?.[1] ?? 'amazonaws.com';

  return new URL(
    `https://transcribestreaming.${region}.${suffix}:8443/stream-transcription-websocket`,
  );
}

/**
 * Presigns Amazon Transcribe's WebSocket URL with SigV4 in the query, as AWS's own client does:
 * `GET`, service `transcribe`, the stream's settings as `language-code`, `media-encoding`,
 * `sample-rate` and `vocabulary-name`, and the empty body's hash.
 */
export async function presignTranscribeUrl(args: {
  query: TranscribeStreamQuery;
  credentials: TranscribeCredentials;
  datetime?: string;
}): Promise<string> {
  const { query, credentials, datetime } = args;
  const url = transcribeEndpoint(query.region);

  url.searchParams.set('language-code', query.languageCode);
  url.searchParams.set('media-encoding', 'pcm');
  url.searchParams.set('sample-rate', String(query.sampleRate));
  if (query.vocabularyName) url.searchParams.set('vocabulary-name', query.vocabularyName);
  url.searchParams.set('X-Amz-Expires', String(EXPIRES_SECONDS));

  const signer = new AwsV4Signer({
    method: 'GET',
    url: url.toString(),
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    sessionToken: credentials.sessionToken,
    service: 'transcribe',
    region: query.region,
    signQuery: true,
    datetime,
  });

  const signed = await signer.sign();

  return signed.url.toString().replace(/^https:/, 'wss:');
}
