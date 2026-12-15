import type { NextApiRequest, NextApiResponse } from "next";
import { env } from "next-runtime-env";

import { publicBaseUrl } from "@kan/api/utils/mcpOAuth";
import { initAuth } from "@kan/auth/server";
import { createDrizzleClient } from "@kan/db/client";

export const oauthAuth = initAuth(createDrizzleClient());

export function oauthBaseUrl(): string | null {
  return publicBaseUrl(env("NEXT_PUBLIC_BASE_URL"));
}

export function oauthSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not configured");
  return secret;
}

export function oauthError(
  res: NextApiResponse,
  status: number,
  error: string,
  description: string,
) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json({ error, error_description: description });
}

export function firstValue(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Session user from the browser cookie only. API keys also open a session in
 * this app, so a request carrying one is refused: a key must not mint keys.
 */
export async function cookieSessionUser(req: NextApiRequest) {
  if (req.headers.authorization || req.headers["x-api-key"]) return null;
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) headers.set(name, value.join(", "));
  }
  const session = await oauthAuth.api.getSession({ headers });
  return session?.user ?? null;
}
