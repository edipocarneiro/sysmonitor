export type ApiProblem = { code?: string; detail?: string; title?: string; correlationId?: string };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

let csrfToken: string | null = null;
const inFlightReads = new Map<string, Promise<unknown>>();

export async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  const response = await fetch("/api/v1/auth/csrf", { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("Não foi possível iniciar uma sessão segura.");
  const body = (await response.json()) as { token: string };
  csrfToken = body.token;
  return body.token;
}

export function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const canShareRead = method === "GET" && !init.body && !init.headers && !init.signal;
  if (!canShareRead) return execute<T>(path, init, method);

  const pending = inFlightReads.get(path);
  if (pending) return pending as Promise<T>;

  const request = execute<T>(path, init, method).finally(() => {
    if (inFlightReads.get(path) === request) inFlightReads.delete(path);
  });
  inFlightReads.set(path, request);
  return request;
}

async function execute<T>(path: string, init: RequestInit, method: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) headers.set("X-XSRF-TOKEN", await ensureCsrf());
  const response = await fetch(path, { ...init, headers, credentials: "include", cache: "no-store" });
  if (response.status === 204) return undefined as T;
  if (!response.ok) {
    let problem: ApiProblem = {};
    try { problem = (await response.json()) as ApiProblem; } catch { /* proxy returned no JSON */ }
    throw new ApiError(response.status, problem.detail ?? problem.title ?? "Não foi possível concluir a operação.");
  }
  return response.json() as Promise<T>;
}

export function clearCsrf() { csrfToken = null; inFlightReads.clear(); }
