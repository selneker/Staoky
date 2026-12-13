/** A documented supplier failure (`error.code`), or an ambiguous one after a timeout. */
export class SupplierError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly retryable: boolean;
  readonly action?: string;
  readonly retryAfterSeconds?: number;
  readonly details?: unknown;
  /**
   * True when the request may have reached the supplier before failing: the order
   * must then be reconciled with GET /orders/:id instead of being resent blindly.
   */
  readonly ambiguous: boolean;

  constructor(input: {
    code: string;
    message: string;
    httpStatus: number;
    retryable: boolean;
    ambiguous?: boolean;
    action?: string;
    retryAfterSeconds?: number;
    details?: unknown;
    cause?: unknown;
  }) {
    super(input.message, input.cause === undefined ? undefined : { cause: input.cause });
    this.name = 'SupplierError';
    this.code = input.code;
    this.httpStatus = input.httpStatus;
    this.retryable = input.retryable;
    this.ambiguous = input.ambiguous ?? false;
    this.action = input.action;
    this.retryAfterSeconds = input.retryAfterSeconds;
    this.details = input.details;
  }
}

export function isSupplierError(error: unknown): error is SupplierError {
  return error instanceof SupplierError;
}
