import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { InvalidRecoveryActionError } from '../services/recovery/recoveryService';
import { AppError } from '../utils/errors';
import { sendError } from '../utils/response';

export function notFoundHandler(req: Request, res: Response): void {
  sendError(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`);
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ZodError) {
    const details = err.issues
      .map((issue) => {
        const path = issue.path.join('.');
        return path ? `${path}: ${issue.message}` : issue.message;
      })
      .join('; ');
    sendError(res, 400, 'VALIDATION_ERROR', details || 'Request validation failed.');
    return;
  }

  if (err instanceof InvalidRecoveryActionError) {
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    sendError(res, 400, 'INVALID_ID', 'The provided resource identifier is invalid.');
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request body.');
    return;
  }

  const safeMessage = 'An unexpected server error occurred.';
  if (process.env.NODE_ENV !== 'test') {
    const logMessage = err instanceof Error ? err.message : 'Unknown error';
    console.error('[error]', logMessage);
  }
  sendError(res, 500, 'INTERNAL_ERROR', safeMessage);
}
