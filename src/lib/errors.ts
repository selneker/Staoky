export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_ERROR'
  | 'MEMBERSHIP_REQUIRED'
  | 'GAME_NOT_ALLOWED'
  | 'PLAYER_NOT_FOUND'
  | 'PAYMENT_REQUIRED'
  | 'IDEMPOTENCY_MISMATCH';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  INTERNAL_ERROR: 500,
  MEMBERSHIP_REQUIRED: 402,
  GAME_NOT_ALLOWED: 403,
  PLAYER_NOT_FOUND: 422,
  PAYMENT_REQUIRED: 402,
  IDEMPOTENCY_MISMATCH: 409,
};

/** An error safe to expose to the caller: code, message, optional details. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }

  static notFound(what: string, id?: string): AppError {
    return new AppError('NOT_FOUND', `${what} not found`, id ? { id } : undefined);
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
