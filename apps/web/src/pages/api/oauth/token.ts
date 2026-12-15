import type { NextApiRequest, NextApiResponse } from "next";

import {
  consumeNonce,
  OAUTH_SCOPE,
  openCode,
  pkceMatches,
  resourceMatches,
} from "@kan/api/utils/mcpOAuth";
import { withRateLimit } from "@kan/api/utils/rateLimit";
import { createLogger } from "@kan/logger";

import {
  firstValue,
  oauthAuth,
  oauthBaseUrl,
  oauthError,
  oauthSecret,
} from "~/server/mcpOAuth";

const log = createLogger("mcp-oauth");

// Exchanges a code for an access token: a new Kan API key of the user who approved.
export default withRateLimit(
  { points: 30, duration: 60 },
  async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "content-type");
      return res.status(204).end();
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method not allowed" });
    }
    const base = oauthBaseUrl();
    if (!base) return res.status(404).json({ error: "Not found" });

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (firstValue(body.grant_type) !== "authorization_code")
      return oauthError(res, 400, "unsupported_grant_type", "Only authorization_code is supported.");

    const grant = openCode(firstValue(body.code), oauthSecret());
    const invalid = () => oauthError(res, 400, "invalid_grant", "The code is invalid, expired or already used.");
    if (!grant || grant.expiresAt < Date.now()) return invalid();
    if (firstValue(body.client_id) !== grant.clientId) return invalid();
    if (firstValue(body.redirect_uri) !== grant.redirectUri) return invalid();
    const resource = firstValue(body.resource);
    if (!resourceMatches(resource, base)) return invalid();
    if (!pkceMatches(firstValue(body.code_verifier), grant.codeChallenge)) return invalid();
    if (!consumeNonce(grant.nonce, grant.expiresAt)) return invalid();

    const expiresIn = grant.days * 24 * 60 * 60;
    const name = grant.redirectUri.startsWith("http://") ? "Claude Code (login)" : "Claude (conector)";
    let key: string;
    try {
      const created = await oauthAuth.api.createApiKey({
        body: { userId: grant.userId, name, prefix: "kan_", expiresIn },
      });
      key = created.key;
    } catch (error) {
      log.error({ err: error }, "Failed to create API key for MCP login");
      return oauthError(res, 500, "server_error", "Could not create the access token.");
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    return res.status(200).json({
      access_token: key,
      token_type: "Bearer",
      expires_in: expiresIn,
      scope: OAUTH_SCOPE,
    });
  },
);
