import { NextResponse } from "next/server";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";

export function okResponse<T, M = Record<string, unknown>>(
  data: T,
  meta?: M,
  init?: ResponseInit | number,
): NextResponse<ApiResponse<T, M>> {
  const responseInit: ResponseInit =
    typeof init === "number" ? { status: init } : (init ?? { status: 200 });
  const body: ApiResponse<T, M> =
    meta !== undefined ? { data, meta } : { data };
  return NextResponse.json(body, responseInit);
}

export function errorResponse(
  error: string,
  status = 400,
  options?: {
    code?: string;
    details?: unknown;
    headers?: HeadersInit;
  },
): NextResponse<ApiErrorResponse> {
  const body: ApiErrorResponse = {
    error,
    ...(options?.code ? { code: options.code } : {}),
    ...(options?.details !== undefined ? { details: options.details } : {}),
  };
  return NextResponse.json(body, {
    status,
    ...(options?.headers ? { headers: options.headers } : {}),
  });
}
