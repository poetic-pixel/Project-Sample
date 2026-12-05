export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function notFoundError(message = 'Resource not found'): AppError {
  return new AppError(404, 'NOT_FOUND', message);
}

export function badRequestError(message = 'Invalid request', code = 'BAD_REQUEST'): AppError {
  return new AppError(400, code, message);
}

export function serviceUnavailableError(
  code = 'DATABASE_UNAVAILABLE',
  message = 'Database connection is unavailable.'
): AppError {
  return new AppError(503, code, message);
}
