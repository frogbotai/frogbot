/** A save the server refused, with its HTTP status and the body it answered with. */
export class SaveRecordError extends Error {
  body?: unknown;
  status?: number;

  constructor(message: string, status?: number, body?: unknown) {
    super(message);
    this.name = 'SaveRecordError';
    this.status = status;
    this.body = body;
  }
}
