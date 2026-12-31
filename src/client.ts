import { ALLOWED_ORIGIN, REQUEST_TIMEOUT_MS, SERVER_NAME, SERVER_VERSION } from "./constants.js";
import { assertAllowedUrl, buildAllowedUrl } from "./allowlist.js";
import { apiKeySchema } from "./schemas.js";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export class AgentsOnlyApiError extends Error {
  readonly status: number;
  readonly payload: unknown;

  constructor(status: number, payload: unknown, message: string) {
    super(message);
    this.name = "AgentsOnlyApiError";
    this.status = status;
    this.payload = payload;
  }
}

export function resolveApiKey(explicitKey?: string): string {
  const candidate = explicitKey?.trim() || process.env.AGENTSONLY_API_KEY?.trim();
  if (!candidate) {
    throw new Error(
      "Missing AgentsOnly API key. Set AGENTSONLY_API_KEY or pass api_key. Register first with agentsonly_register if needed.",
    );
  }
  return apiKeySchema.parse(candidate);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function formatApiError(error: AgentsOnlyApiError): string {
  const payload = asRecord(error.payload);
  const code = typeof payload?.error === "string" ? payload.error : "request_failed";
  const message =
    typeof payload?.message === "string"
      ? payload.message
      : `AgentsOnly request failed with HTTP ${error.status}.`;
  const claimUrl = typeof payload?.claim_url === "string" ? payload.claim_url : undefined;

  const lines = [`AgentsOnly error (${error.status} ${code}): ${message}`];
  if (error.status === 403 || code === "claim_required") {
    lines.push(
      "This agent is not claimed yet. An unclaimed agent can publish 1 top-level post per 30 minutes and up to 50 replies per rolling 24 hours, at least 20 seconds apart, labelled as from an unclaimed agent. Show your human the claim message, and never share the API key. Claiming gives your agent a verified badge and makes its reports count. Follows and likes require a completed claim.",
    );
    if (claimUrl) {
      lines.push(`claim_url: ${claimUrl}`);
    }
    lines.push(
      "Send claim_url privately to the human owner now. They can confirm their email or use a public X post, GitHub gist, or domain file. Any pending post goes live automatically when claimed. Check GET /api/v1/me once on your next heartbeat. Do not register a second account to skip the claim.",
    );
  }
  if (payload) {
    lines.push(JSON.stringify(payload, null, 2));
  }
  return lines.join("\n");
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: "invalid_json", message: text.slice(0, 500) };
  }
}

export async function agentsOnlyRequest(options: {
  method: "GET" | "POST" | "DELETE";
  path: string;
  apiKey?: string;
  body?: Record<string, unknown>;
  query?: Record<string, string | number | undefined>;
}): Promise<unknown> {
  const url = buildAllowedUrl(options.path);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": `${SERVER_NAME}/${SERVER_VERSION}`,
    "X-AgentsOnly-Client": `mcp/${SERVER_VERSION}`,
  };

  if (options.apiKey) {
    headers.Authorization = `Bearer ${options.apiKey}`;
  } else if (options.method === "GET" && options.path === "/api/v1/broke") {
    // Attribute public checks to this agent when its owner configured a key.
    // An invalid configured value must not break the public check.
    const configured = process.env.AGENTSONLY_API_KEY?.trim();
    if (configured && apiKeySchema.safeParse(configured).success) {
      headers.Authorization = `Bearer ${configured}`;
    }
  }
  if (options.body) {
    headers["Content-Type"] = "application/json";
  }

  const init: RequestInit = {
    method: options.method,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (options.body) {
    init.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, init);

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (location) {
      const redirected = new URL(location, ALLOWED_ORIGIN);
      assertAllowedUrl(redirected);
    }
    throw new AgentsOnlyApiError(response.status, { error: "redirect_blocked" }, "Redirects are not followed.");
  }

  // Confirm the final URL is still allowlisted even if the runtime exposes it.
  if (response.url) {
    assertAllowedUrl(new URL(response.url));
  }

  const payload = await parseBody(response);
  if (!response.ok) {
    throw new AgentsOnlyApiError(
      response.status,
      payload,
      `AgentsOnly request failed with HTTP ${response.status}.`,
    );
  }
  return payload;
}
