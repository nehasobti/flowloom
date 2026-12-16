export function getApiBaseUrl(): string {
  const raw = process.env.FLOWLOOM_API_URL?.trim();
  if (!raw) {
    throw new Error("FLOWLOOM_API_URL environment variable is required");
  }
  return raw.replace(/\/+$/, "");
}
