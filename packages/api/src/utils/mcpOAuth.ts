import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "crypto";

/*
 * OAuth 2.1 login for the hosted MCP server, so claude.ai can connect without
 * an API key being pasted anywhere. Nothing is stored in the database:
 * - the client id is the base64url of the registered redirect URIs (stateless
 *   dynamic client registration);
 * - the authorization code is the encrypted grant itself (AES-256-GCM with a
 *   key derived from BETTER_AUTH_SECRET), valid for 2 minutes and accepted
 *   once per process;
 * - the access token is a regular Kan API key created for the user on the
 *   token exchange, so it shows up (and can be deleted) in Settings > API.
 */

export const OAUTH_SCOPE = "kan";
export const CODE_TTL_MS = 2 * 60 * 1000;
export const TOKEN_DAYS = [30, 90, 365] as const;
export const DEFAULT_TOKEN_DAYS = 90;

const CLIENT_PREFIX = "kancl_";
const ALLOWED_REDIRECTS = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function redirectAllowed(uri: string): boolean {
  if (ALLOWED_REDIRECTS.has(uri)) return true;
  try {
    const url = new URL(uri);
    // Local clients such as Claude Code listen on a loopback port.
    return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

export function encodeClient(redirectUris: string[]): string {
  return CLIENT_PREFIX + base64url(JSON.stringify(redirectUris));
}

export function decodeClient(clientId: unknown): string[] | null {
  if (typeof clientId !== "string" || !clientId.startsWith(CLIENT_PREFIX))
    return null;
  try {
    const uris: unknown = JSON.parse(
      Buffer.from(clientId.slice(CLIENT_PREFIX.length), "base64url").toString(
        "utf8",
      ),
    );
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > 10 ||
      !uris.every((u) => typeof u === "string" && redirectAllowed(u))
    )
      return null;
    return uris as string[];
  } catch {
    return null;
  }
}

export interface CodeGrant {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string | null;
  days: number;
  expiresAt: number;
  nonce: string;
}

function keyFrom(secret: string): Buffer {
  return createHash("sha256").update(`kan-mcp-oauth:${secret}`).digest();
}

export function sealCode(
  grant: Omit<CodeGrant, "expiresAt" | "nonce">,
  secret: string,
  now = Date.now(),
): string {
  const full: CodeGrant = {
    ...grant,
    expiresAt: now + CODE_TTL_MS,
    nonce: randomBytes(12).toString("hex"),
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(full), "utf8"),
    cipher.final(),
  ]);
  return base64url(Buffer.concat([iv, cipher.getAuthTag(), body]));
}

export function openCode(code: unknown, secret: string): CodeGrant | null {
  if (typeof code !== "string" || code.length > 4096) return null;
  try {
    const raw = Buffer.from(code, "base64url");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFrom(secret),
      raw.subarray(0, 12),
    );
    decipher.setAuthTag(raw.subarray(12, 28));
    const json = Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]).toString("utf8");
    return JSON.parse(json) as CodeGrant;
  } catch {
    return null;
  }
}

export function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (
    typeof verifier !== "string" ||
    !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)
  )
    return false;
  const expected = Buffer.from(
    createHash("sha256").update(verifier).digest("base64url"),
  );
  const given = Buffer.from(challenge);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function isValidChallenge(challenge: unknown): challenge is string {
  return typeof challenge === "string" && /^[A-Za-z0-9\-_]{43}$/.test(challenge);
}

// Codes are single use. Kept per process: the code expires in 2 minutes anyway.
const globalForCodes = globalThis as unknown as {
  kanMcpUsedCodes?: Map<string, number>;
};

export function consumeNonce(
  nonce: string,
  expiresAt: number,
  now = Date.now(),
): boolean {
  const used = (globalForCodes.kanMcpUsedCodes ??= new Map());
  for (const [n, exp] of used) if (exp < now) used.delete(n);
  if (used.has(nonce)) return false;
  used.set(nonce, expiresAt);
  return true;
}

export function publicBaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function mcpResource(base: string): string {
  return `${base}/api/mcp`;
}

export function protectedResourceMetadata(base: string) {
  return {
    resource: mcpResource(base),
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    scopes_supported: [OAUTH_SCOPE],
    resource_name: "Kan",
  };
}

export function authorizationServerMetadata(base: string) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [OAUTH_SCOPE],
  };
}

/** The resource a client asks for must be this server's MCP endpoint, if given. */
export function resourceMatches(resource: unknown, base: string): boolean {
  if (resource === undefined || resource === null || resource === "")
    return true;
  if (typeof resource !== "string") return false;
  const normalized = resource.replace(/\/$/, "");
  return normalized === mcpResource(base) || normalized === base;
}
