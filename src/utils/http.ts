export async function parseJsonSafe<T>(
  response: Response,
  fallback: T,
  context: string,
): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn(`[${context}] Failed to parse JSON response:`, err);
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
  const raw = await res.text();
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (err) {
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`, { cause: err });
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
    throw new Error(errMsg);
  }
  if (parsed === null) {
    throw new Error("Empty response from server");
  }
  return parsed as T;
}
