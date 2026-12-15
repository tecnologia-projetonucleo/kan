import { createHash } from "crypto";
import { describe, expect, it } from "vitest";

import {
  authorizationServerMetadata,
  consumeNonce,
  decodeClient,
  encodeClient,
  isValidChallenge,
  openCode,
  pkceMatches,
  protectedResourceMetadata,
  publicBaseUrl,
  redirectAllowed,
  resourceMatches,
  sealCode,
} from "./mcpOAuth";

const SECRET = "test-secret";
const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const verifier = "a".repeat(43) + "-._~xyz";
const challenge = createHash("sha256").update(verifier).digest("base64url");

const grant = {
  userId: "user-1",
  clientId: encodeClient([CLAUDE]),
  redirectUri: CLAUDE,
  codeChallenge: challenge,
  resource: "https://kan.example.com/api/mcp",
  days: 90,
};

describe("redirectAllowed", () => {
  it.each([
    [CLAUDE, true],
    ["https://claude.com/api/mcp/auth_callback", true],
    ["http://localhost:33418/callback", true],
    ["http://127.0.0.1:5000/cb", true],
    ["https://evil.example/api/mcp/auth_callback", false],
    ["https://claude.ai.evil.example/api/mcp/auth_callback", false],
    ["http://example.com/cb", false],
    ["not a url", false],
  ])("%s -> %s", (uri, expected) => {
    expect(redirectAllowed(uri)).toBe(expected);
  });
});

describe("client ids", () => {
  it("round-trips the redirect URIs", () => {
    expect(decodeClient(encodeClient([CLAUDE]))).toEqual([CLAUDE]);
  });

  it("rejects ids that are not ours or carry a forbidden redirect", () => {
    expect(decodeClient("abc")).toBeNull();
    expect(decodeClient(123)).toBeNull();
    expect(decodeClient("kancl_%%%")).toBeNull();
    expect(decodeClient(encodeClient(["https://evil.example/cb"]))).toBeNull();
    expect(decodeClient(encodeClient([]))).toBeNull();
  });
});

describe("authorization codes", () => {
  it("open what was sealed and keep a 2 minute expiry", () => {
    const now = 1_000_000;
    const code = sealCode(grant, SECRET, now);
    const opened = openCode(code, SECRET);
    expect(opened).toMatchObject({ ...grant, expiresAt: now + 120_000 });
    expect(opened?.nonce).toMatch(/^[0-9a-f]{24}$/);
  });

  it("refuse tampered codes and codes sealed with another secret", () => {
    const code = sealCode(grant, SECRET);
    expect(openCode(code, "other-secret")).toBeNull();
    const flipped = code.slice(0, -2) + (code.endsWith("A") ? "BB" : "AA");
    expect(openCode(flipped, SECRET)).toBeNull();
    expect(openCode("short", SECRET)).toBeNull();
    expect(openCode(undefined, SECRET)).toBeNull();
  });

  it("are accepted only once", () => {
    const now = Date.now();
    expect(consumeNonce("n-1", now + 1000, now)).toBe(true);
    expect(consumeNonce("n-1", now + 1000, now)).toBe(false);
    expect(consumeNonce("n-2", now + 1000, now)).toBe(true);
  });
});

describe("PKCE", () => {
  it("accepts the right verifier only", () => {
    expect(isValidChallenge(challenge)).toBe(true);
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches("b".repeat(43), challenge)).toBe(false);
    expect(pkceMatches("short", challenge)).toBe(false);
    expect(pkceMatches(undefined, challenge)).toBe(false);
    expect(isValidChallenge("plain")).toBe(false);
  });
});

describe("metadata", () => {
  const base = "https://kan.example.com";

  it("normalizes the public URL", () => {
    expect(publicBaseUrl("https://kan.example.com/")).toBe(base);
    expect(publicBaseUrl("nope")).toBeNull();
    expect(publicBaseUrl(undefined)).toBeNull();
  });

  it("describes the MCP resource and its login", () => {
    expect(protectedResourceMetadata(base)).toMatchObject({
      resource: `${base}/api/mcp`,
      authorization_servers: [base],
    });
    expect(authorizationServerMetadata(base)).toMatchObject({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/api/oauth/token`,
      registration_endpoint: `${base}/api/oauth/register`,
      code_challenge_methods_supported: ["S256"],
    });
  });

  it("only accepts this server as the resource", () => {
    expect(resourceMatches(undefined, base)).toBe(true);
    expect(resourceMatches(`${base}/api/mcp`, base)).toBe(true);
    expect(resourceMatches(`${base}/api/mcp/`, base)).toBe(true);
    expect(resourceMatches("https://other.example/api/mcp", base)).toBe(false);
  });
});
