"use client";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Codes that mean "you're no longer signed in" — the app sends the person to the login page. */
const SIGNED_OUT_CODES = ["NOT_SIGNED_IN", "SESSION_IDLE_TIMEOUT", "ACCOUNT_DISABLED"];

/** Sent on `window` after any change to an order or a ticket, so the counts in the sidebar can follow. */
export const WORK_CHANGED = "work-changed";

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    credentials: "same-origin",
    cache: "no-store",
    ...rest,
    headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.ok && /^\/(orders|support)/.test(path) && (rest.method ?? "GET") !== "GET") window.dispatchEvent(new Event(WORK_CHANGED));
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.code ?? (res.status === 401 ? "NOT_SIGNED_IN" : "ERROR");
    const message = data?.message ?? `Request failed (${res.status})`;
    if (res.status === 401 && SIGNED_OUT_CODES.includes(code) && typeof window !== "undefined") {
      const reason = code === "SESSION_IDLE_TIMEOUT" ? "idle" : code === "ACCOUNT_DISABLED" ? "disabled" : "expired";
      window.location.assign(`/login?reason=${reason}`);
    }
    if (res.status === 403 && code === "TWO_FACTOR_SETUP_REQUIRED" && typeof window !== "undefined") {
      window.location.assign("/setup-2fa");
    }
    throw new ApiError(res.status, code, message);
  }
  return data as T;
}
