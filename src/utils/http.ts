export class HttpRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    options?: ErrorOptions & { code?: string },
  ) {
    super(message, options);
    this.name = "HttpRequestError";
    this.status = status;
    this.code = options?.code;
  }
}

export async function parseJsonSafe<T>(
  response: Response,
  fallback: T,
  context: string,
): Promise<T> {
  void context;
  try {
    return (await response.json()) as T;
  } catch {
    return fallback;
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
    const errMsg =
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof (parsed as { error?: unknown }).error === "string" &&
      (parsed as { error: string }).error.trim().length > 0
        ? (parsed as { error: string }).error.trim()
        : `Request failed (${res.status})`;
    const errCode =
      parsed &&
      typeof parsed === "object" &&
      "code" in parsed &&
      typeof (parsed as { code?: unknown }).code === "string" &&
      (parsed as { code: string }).code.trim().length > 0
        ? (parsed as { code: string }).code.trim()
        : undefined;
    throw new HttpRequestError(
      errMsg,
      res.status,
      errCode ? { code: errCode } : undefined,
    );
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
