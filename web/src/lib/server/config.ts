export function getApiBaseUrl(): string {
  const raw = process.env.FLOWLOOM_API_URL?.trim();
  if (!raw) {
    throw new Error("FLOWLOOM_API_URL environment variable is required");
  }
  return raw.replace(/\/+$/, "");
}

export function getPublicApiBaseUrl(): string {
  const raw = process.env.FLOWLOOM_PUBLIC_API_URL?.trim();
  if (raw) {
    return raw.replace(/\/+$/, "");
  }
  return getApiBaseUrl();
}
