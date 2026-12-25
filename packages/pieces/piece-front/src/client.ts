import { frontAuth } from './config.js';

const baseUrl = 'https://api2.frontapp.com';

type FrontResponse = Record<string, unknown>;

export type FrontClient = {
  request: (method: string, path: string, body?: BodyInit | object) => Promise<FrontResponse>;
};

export function createFrontClient({ auth }: { auth: unknown }): FrontClient {
  const { apiToken } = frontAuth.parse(auth);

  return {
    async request(method, path, body) {
      const url = new URL(path, baseUrl);

      if (url.origin !== baseUrl) throw new Error('Path must target the Front API.');

      const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${apiToken}`,
          ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');

        throw new Error(`Front request failed (${response.status})${detail ? `: ${detail}` : ''}`);
      }

      if (response.status === 204) return {};

      return (await response.json()) as FrontResponse;
    },
  };
}

/** The body Front takes: empty values and `omit` left out, top-level names in snake_case. */
export function toBody(input: Record<string, unknown>, omit: string[] = []) {
  return Object.fromEntries(
    Object.entries(input)
      .filter(([key, value]) => !omit.includes(key) && value !== undefined && value !== '')
      .map(([key, value]) => [
        key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
        value,
      ]),
  );
}

export function query(values: Record<string, unknown>) {
  const params = new URLSearchParams();

  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value));
  });

  const encoded = params.toString();

  return encoded ? `?${encoded}` : '';
}
