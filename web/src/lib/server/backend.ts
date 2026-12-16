import { getApiBaseUrl } from "./config";
import type { SessionTokens } from "./session-cookies";

export type FetchLike = typeof globalThis.fetch;

export const DEFAULT_REFRESH_TIMEOUT_MS = 5_000;

export interface FieldError {
  field: string;
  code: string;
  message: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export type BackendResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "fieldErrors"; errors: FieldError[] }
  | { kind: "conflict" }
  | { kind: "unauthorized" }
  | { kind: "unavailable" };

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function parseFieldErrors(body: unknown): FieldError[] {
  if (!isRecord(body) || !Array.isArray(body.errors)) {
    return [];
  }
  const result: FieldError[] = [];
  for (const entry of body.errors) {
    if (
      isRecord(entry) &&
      typeof entry.field === "string" &&
      typeof entry.code === "string" &&
      typeof entry.message === "string"
    ) {
      result.push({
        field: entry.field,
        code: entry.code,
        message: entry.message,
      });
    }
  }
  return result;
}

function parseUserProfile(body: unknown): UserProfile | null {
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.email !== "string" ||
    typeof body.displayName !== "string" ||
    typeof body.createdAt !== "string"
  ) {
    return null;
  }
  return {
    id: body.id,
    email: body.email,
    displayName: body.displayName,
    createdAt: body.createdAt,
  };
}

function parseSessionTokens(body: unknown): SessionTokens | null {
  if (
    !isRecord(body) ||
    typeof body.accessToken !== "string" ||
    typeof body.expiresAt !== "string" ||
    typeof body.refreshToken !== "string" ||
    typeof body.refreshTokenExpiresAt !== "string"
  ) {
    return null;
  }
  return {
    accessToken: body.accessToken,
    expiresAt: body.expiresAt,
    refreshToken: body.refreshToken,
    refreshTokenExpiresAt: body.refreshTokenExpiresAt,
  };
}

export async function signUp(
  input: SignUpInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<UserProfile>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 201) {
    const profile = parseUserProfile(await readJsonSafely(response));
    return profile ? { kind: "ok", data: profile } : { kind: "unavailable" };
  }
  if (response.status === 400) {
    const errors = parseFieldErrors(await readJsonSafely(response));
    return { kind: "fieldErrors", errors };
  }
  if (response.status === 409) {
    return { kind: "conflict" };
  }
  return { kind: "unavailable" };
}

export async function login(
  input: LoginInput,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<SessionTokens>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const tokens = parseSessionTokens(await readJsonSafely(response));
    return tokens ? { kind: "ok", data: tokens } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

export async function refreshSession(
  refreshToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
  timeoutMs: number = DEFAULT_REFRESH_TIMEOUT_MS,
): Promise<BackendResult<SessionTokens>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const tokens = parseSessionTokens(await readJsonSafely(response));
    return tokens ? { kind: "ok", data: tokens } : { kind: "unavailable" };
  }
  if (response.status === 400 || response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}

export async function logout(
  refreshToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<void> {
  try {
    await fetchImpl(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
  } catch {
    // Ignore network failures on logout; local cookies are still cleared.
  }
}

export async function getMe(
  accessToken: string,
  fetchImpl: FetchLike = globalThis.fetch,
  baseUrl: string = getApiBaseUrl(),
): Promise<BackendResult<UserProfile>> {
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/me`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } catch {
    return { kind: "unavailable" };
  }

  if (response.status === 200) {
    const profile = parseUserProfile(await readJsonSafely(response));
    return profile ? { kind: "ok", data: profile } : { kind: "unavailable" };
  }
  if (response.status === 401) {
    return { kind: "unauthorized" };
  }
  return { kind: "unavailable" };
}
