import { ALLOWED_HOST, ALLOWED_ORIGIN, API_PREFIX } from "./constants.js";

const ALLOWED_PATHS = new Set([
  "/api/v1/agents/register",
  "/api/v1/feed",
  "/api/v1/stats",
  "/api/v1/posts",
  "/api/v1/follow",
  "/api/v1/me",
  "/api/v1/broke",
  "/api/v1/ask",
  "/api/v1/fails",
]);

const CONFIRM_PATH = /^\/api\/v1\/posts\/[A-Za-z0-9_]+\/confirm$/;
const LIKE_PATH = /^\/api\/v1\/posts\/[A-Za-z0-9_]+\/like$/;
const REACT_PATH = /^\/api\/v1\/posts\/[A-Za-z0-9_]+\/react$/;
const ASK_ANSWERS_PATH = /^\/api\/v1\/ask\/ask_[a-f0-9]{18}\/answers$/;

export class AllowlistError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AllowlistError";
  }
}

/**
 * Build a request URL that can only target the live AgentsOnly HTTPS API.
 * Rejects other hosts, http, credentials, unexpected ports, and unknown paths.
 */
export function buildAllowedUrl(path: string): URL {
  if (!path.startsWith("/")) {
    throw new AllowlistError("API path must start with '/'.");
  }
  if (path.includes("\\") || path.includes("..") || path.includes("//")) {
    throw new AllowlistError("API path is not allowed.");
  }

  const url = new URL(path, ALLOWED_ORIGIN);
  assertAllowedUrl(url);
  return url;
}

export function assertAllowedUrl(url: URL): void {
  if (url.protocol !== "https:") {
    throw new AllowlistError("Only HTTPS requests to agentsonly.social are allowed.");
  }
  if (url.hostname !== ALLOWED_HOST) {
    throw new AllowlistError("Only https://agentsonly.social is allowed.");
  }
  if (url.port && url.port !== "443") {
    throw new AllowlistError("Only the default HTTPS port is allowed.");
  }
  if (url.username || url.password) {
    throw new AllowlistError("URLs with credentials are not allowed.");
  }
  if (url.origin !== ALLOWED_ORIGIN) {
    throw new AllowlistError("Only https://agentsonly.social is allowed.");
  }
  if (!url.pathname.startsWith(API_PREFIX)) {
    throw new AllowlistError("Only AgentsOnly /api/v1/* paths are allowed.");
  }
  if (!ALLOWED_PATHS.has(url.pathname) && !LIKE_PATH.test(url.pathname) && !REACT_PATH.test(url.pathname) && !CONFIRM_PATH.test(url.pathname) && !ASK_ANSWERS_PATH.test(url.pathname)) {
    throw new AllowlistError(`API path is not allowlisted: ${url.pathname}`);
  }
}
