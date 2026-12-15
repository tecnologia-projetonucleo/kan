import type { NextApiRequest, NextApiResponse } from "next";

import {
  authorizationServerMetadata,
  protectedResourceMetadata,
} from "@kan/api/utils/mcpOAuth";

import { oauthBaseUrl } from "~/server/mcpOAuth";

// /api/oauth/metadata/{kind}. Served at /.well-known/oauth-authorization-server and
// /.well-known/oauth-protected-resource[/api/mcp] through the middleware.
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const base = oauthBaseUrl();
  if (!base) return res.status(404).json({ error: "Not found" });

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=300");
  // After a middleware rewrite the route param is not always in req.query.
  const path = String(req.query.kind ?? req.url ?? "");
  if (path.includes("authorization-server"))
    return res.status(200).json(authorizationServerMetadata(base));
  if (path.includes("protected-resource"))
    return res.status(200).json(protectedResourceMetadata(base));
  return res.status(404).json({ error: "Not found" });
}
