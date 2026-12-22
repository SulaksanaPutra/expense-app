export class HttpRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(
    message: string,
    status: number,
    options?: ErrorOptions & { code?: string; details?: unknown },
  ) {
    super(message, options);
    this.name = "HttpRequestError";
    this.status = status;
    this.code = options?.code;
    this.details = options?.details;
  }
}

export function extractApiErrorMessage(
  payload: unknown,
  fallback: string,
): string {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof (payload as { error?: unknown }).error === "string"
  ) {
    const trimmed = (payload as { error: string }).error.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return fallback;
}

export async function parseJsonSafe<T>(
  response: Response,
  fallback: T,
  context?: string,
): Promise<T>;
export async function parseJsonSafe<T>(response: Response): Promise<T | null>;
export async function parseJsonSafe<T>(
  response: Response,
  fallback?: T,
  context?: string,
): Promise<T | null> {
  void context;
  const resolvedFallback = (
    fallback === undefined ? null : fallback
  ) as T | null;
  try {
    if (typeof response.text === "function") {
      const raw = await response.text();
      if (!raw.trim()) {
        return resolvedFallback;
      }
      return JSON.parse(raw) as T;
    }
    return (await response.json()) as T;
  } catch {
    return resolvedFallback;
  }
}

export async function fetchJson<T>(
  url: string,
  signalOrInit?: AbortSignal | RequestInit,
): Promise<T> {
  const init: RequestInit | undefined =
    signalOrInit === undefined
      ? undefined
      : signalOrInit instanceof AbortSignal
        ? { signal: signalOrInit }
        : signalOrInit;
  const res = await fetch(url, init);
  let parsed: unknown = null;
  if (typeof res.text === "function") {
    const raw = await res.text();
    if (raw.trim().length > 0) {
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch (err) {
        if (!res.ok) {
          throw new HttpRequestError(
            `Request failed (${res.status})`,
            res.status,
            {
              cause: err,
            },
          );
        }
        throw new Error("Invalid JSON response from server", { cause: err });
      }
    }
  } else if (typeof res.json === "function") {
    try {
      parsed = (await res.json()) as unknown;
    } catch (err) {
      if (!res.ok) {
        throw new HttpRequestError(
          `Request failed (${res.status})`,
          res.status,
          {
            cause: err,
          },
        );
      }
      throw new Error("Invalid JSON response from server", { cause: err });
    }
  }
  if (!res.ok) {
    const errMsg = extractApiErrorMessage(
      parsed,
      `Request failed (${res.status})`,
    );
    const errCode =
      parsed &&
      typeof parsed === "object" &&
      "code" in parsed &&
      typeof (parsed as { code?: unknown }).code === "string" &&
      (parsed as { code: string }).code.trim().length > 0
        ? (parsed as { code: string }).code.trim()
        : undefined;
    const errDetails =
      parsed && typeof parsed === "object" && "details" in parsed
        ? (parsed as { details?: unknown }).details
        : undefined;
    throw new HttpRequestError(errMsg, res.status, {
      ...(errCode ? { code: errCode } : {}),
      ...(errDetails !== undefined ? { details: errDetails } : {}),
    });
  }
  if (parsed === null) {
    throw new Error("Empty response from server");
  }
  return parsed as T;
}

export async function fetchJsonOrEmptyList<T extends { data: unknown[] }>(
  url: string,
  signalOrInit?: AbortSignal | RequestInit,
): Promise<T> {
  try {
    return await fetchJson<T>(url, signalOrInit);
  } catch (err) {
    if (
      err instanceof HttpRequestError &&
      err.status === 404 &&
      err.code !== "NOT_FOUND"
    ) {
      return { data: [] } as unknown as T;
    }
    throw err;
  }
}

export async function fetchJsonOrNull<T>(
  url: string,
  signalOrInit?: AbortSignal | RequestInit,
): Promise<T | null> {
  try {
    return await fetchJson<T>(url, signalOrInit);
  } catch (err) {
    if (
      err instanceof HttpRequestError &&
      err.status === 404 &&
      err.code !== "NOT_FOUND"
    ) {
      return null;
    }
    throw err;
  }
}

export async function fetchResponse(
  url: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(url, init);
}
