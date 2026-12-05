import type { NextFunction, Request, Response } from 'express';
import { serviceUnavailableError } from '../utils/errors';

export function createRequireDatabaseMiddleware(isConnected: () => boolean) {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    if (!isConnected()) {
      next(
        serviceUnavailableError(
          'DATABASE_UNAVAILABLE',
          'Database connection is unavailable. Verify MONGODB_URI and MongoDB Atlas connectivity.'
        )
      );
      return;
    }
    next();
  };
}
