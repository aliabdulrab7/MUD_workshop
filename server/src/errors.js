export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const BadRequest   = (msg, details) => new AppError(400, 'BAD_REQUEST', msg, details);
export const Unauthorized = (msg = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', msg);
export const Forbidden    = (msg = 'Forbidden') => new AppError(403, 'FORBIDDEN', msg);
export const NotFound     = (msg = 'Not found') => new AppError(404, 'NOT_FOUND', msg);
export const Conflict     = (msg, details) => new AppError(409, 'CONFLICT', msg, details);
export const Unprocessable = (msg, details) => new AppError(422, 'UNPROCESSABLE', msg, details);
