import type { NextApiRequest, NextApiResponse } from "next";

import {
  encodeClient,
  OAUTH_SCOPE,
  redirectAllowed,
} from "@kan/api/utils/mcpOAuth";
import { withRateLimit } from "@kan/api/utils/rateLimit";

import { oauthError } from "~/server/mcpOAuth";

// Dynamic client registration (RFC 7591) without storage: the client id
// carries its redirect URIs, which must be Claude's callback or loopback.
export default withRateLimit(
  { points: 30, duration: 60 },
  (req: NextApiRequest, res: NextApiResponse) => {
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

    const body = (req.body ?? {}) as { redirect_uris?: unknown; client_name?: unknown };
    const uris = body.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      uris.length > 10 ||
      !uris.every((u) => typeof u === "string")
    )
      return oauthError(
        res,
        400,
        "invalid_redirect_uri",
        "redirect_uris must list one to ten URIs.",
      );
    const bad = (uris as string[]).find((u) => !redirectAllowed(u));
    if (bad)
      return oauthError(
        res,
        400,
        "invalid_redirect_uri",
        `Redirect URI not allowed: ${bad}`,
      );

    res.setHeader("Cache-Control", "no-store");
    return res.status(201).json({
      client_id: encodeClient(uris as string[]),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name:
        typeof body.client_name === "string"
          ? body.client_name.slice(0, 100)
          : "MCP client",
      redirect_uris: uris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: OAUTH_SCOPE,
    });
  },
);
