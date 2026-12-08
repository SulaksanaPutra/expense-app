import type { ApiResponse } from "@/dto/common";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  RateLimitError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";

export function okResponse<T, M = Record<string, unknown>>(
  data: T,
  meta?: M,
): ApiResponse<T, M> {
  return meta !== undefined ? { data, meta } : { data };
}

export function errorResponse(
  error: string,
  status = 400,
  options?: {
    code?: string;
    details?: unknown;
  },
): never {
  const code = options?.code;
  const details = options?.details;

  switch (status) {
    case 401:
      throw new UnauthorizedError(error, code);
    case 403:
      throw new ForbiddenError(error, code, details);
    case 404:
      throw new NotFoundError(error, code, details);
    case 409:
      throw new ConflictError(error, code, details);
    case 429:
      throw new RateLimitError(error, undefined, code);
    case 503:
      throw new ServiceUnavailableError(error, code, details);
    case 500:
      throw new InternalServerError(error, code, details);
    default:
      throw new BadRequestError(error, code, details);
  }
}
