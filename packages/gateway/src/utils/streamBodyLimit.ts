import { BodyTooLargeError } from '../errors/gatewayError.js';

/** Caps a request body: a declared size over the cap is refused at once, an undeclared one while it is read. */
export function limitRequestBody(request: Request, maxBytes: number): Request {
  const declared = request.headers.get('content-length');
  const size = declared && /^\d+$/.test(declared) ? Number(declared) : undefined;

  if (size !== undefined && size > maxBytes) {
    throw new BodyTooLargeError({
      message: `Request body exceeds ${maxBytes} bytes`,
      param: 'content-length',
    });
  }

  if (size !== undefined || !request.body) return request;

  return new Request(request, {
    body: enforceStreamBodyLimit(request.body, maxBytes),
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });
}

function enforceStreamBodyLimit(
  body: ReadableStream<Uint8Array>,
  maxBodyBytes: number,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let bytes = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();

        return;
      }

      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        controller.error(
          new BodyTooLargeError({
            message: `Request body exceeds ${maxBodyBytes} bytes`,
            param: '(body)',
          }),
        );

        return;
      }

      controller.enqueue(value);
    },
    cancel: () => reader.cancel(),
  });
}
