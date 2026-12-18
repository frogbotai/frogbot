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

/** The stream's endpoint, unsigned. */
export function transcribeEndpoint(region: string): URL {
  return new URL(
    `https://transcribestreaming.${region}.amazonaws.com:8443/stream-transcription-websocket`,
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
