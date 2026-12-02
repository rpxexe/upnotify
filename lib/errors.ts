export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "TOO_MANY_REQUESTS"
  | "PAYLOAD_TOO_LARGE"
  | "CONFIGURATION_ERROR"
  | "EXTERNAL_SERVICE_ERROR"
  | "INTERNAL_ERROR";

export interface AppErrorOptions {
  code: ErrorCode;
  statusCode: number;
  message: string;
  details?: Record<string, unknown>;
  cause?: unknown;
  isOperational?: boolean;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;
  readonly isOperational: boolean;

  constructor(options: AppErrorOptions) {
    super(options.message, { cause: options.cause });
    this.name = new.target.name;
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.details = options.details;
    this.isOperational = options.isOperational ?? true;
  }
}

export class ValidationError extends AppError {
  constructor(
    message = "Invalid input data",
    details?: Record<string, unknown>
  ) {
    super({
      code: "VALIDATION_ERROR",
      statusCode: 400,
      message,
      details,
    });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required") {
    super({
      code: "UNAUTHORIZED",
      statusCode: 401,
      message,
    });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action") {
    super({
      code: "FORBIDDEN",
      statusCode: 403,
      message,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Requested resource was not found") {
    super({
      code: "NOT_FOUND",
      statusCode: 404,
      message,
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource already exists") {
    super({
      code: "CONFLICT",
      statusCode: 409,
      message,
    });
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(
    message = "Too many requests. Please wait before trying again.",
    retryAfterSeconds = 60
  ) {
    super({
      code: "TOO_MANY_REQUESTS",
      statusCode: 429,
      message,
      details: { retryAfterSeconds },
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = "Request payload exceeds the allowed size limit") {
    super({
      code: "PAYLOAD_TOO_LARGE",
      statusCode: 413,
      message,
    });
  }
}

export class ConfigurationError extends AppError {
  constructor(message = "Server configuration is incomplete", cause?: unknown) {
    super({
      code: "CONFIGURATION_ERROR",
      statusCode: 503,
      message,
      cause,
      isOperational: true,
    });
  }
}

export class ExternalServiceError extends AppError {
  constructor(
    message = "An external dependency failed to respond",
    cause?: unknown
  ) {
    super({
      code: "EXTERNAL_SERVICE_ERROR",
      statusCode: 502,
      message,
      cause,
    });
  }
}

export class InternalError extends AppError {
  constructor(message = "An unexpected internal error occurred", cause?: unknown) {
    super({
      code: "INTERNAL_ERROR",
      statusCode: 500,
      message,
      cause,
      isOperational: false,
    });
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toAppError(error: unknown): AppError {
  if (isAppError(error)) {
    return error;
  }

  if (error instanceof Error) {
    return new InternalError(error.message || "Unexpected error", error);
  }

  return new InternalError("Unexpected non-error failure", error);
}

export interface SerializedError {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export function serializeErrorForClient(error: unknown): {
  status: number;
  body: SerializedError;
} {
  const appError = toAppError(error);
  const hideInternalDetails =
    appError.statusCode >= 500 && process.env.NODE_ENV === "production";

  return {
    status: appError.statusCode,
    body: {
      error: {
        code: appError.code,
        message: hideInternalDetails
          ? "An unexpected server error occurred"
          : appError.message,
        ...(appError.details && !hideInternalDetails
          ? { details: appError.details }
          : {}),
      },
    },
  };
}
