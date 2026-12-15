import type { NextApiRequest, NextApiResponse } from "next";

import {
  decodeClient,
  DEFAULT_TOKEN_DAYS,
  isValidChallenge,
  resourceMatches,
  sealCode,
  TOKEN_DAYS,
} from "@kan/api/utils/mcpOAuth";
import { withRateLimit } from "@kan/api/utils/rateLimit";

import {
  cookieSessionUser,
  firstValue,
  oauthBaseUrl,
  oauthSecret,
} from "~/server/mcpOAuth";

interface AuthorizeParams {
  client_id?: unknown;
  redirect_uri?: unknown;
  response_type?: unknown;
  code_challenge?: unknown;
  code_challenge_method?: unknown;
  state?: unknown;
  resource?: unknown;
}

type Checked =
  | { ok: true; clientId: string; redirectUri: string; challenge: string; resource: string | null; state: string | null }
  | { ok: false; message: string };

function check(params: AuthorizeParams, base: string): Checked {
  const clientId = firstValue(params.client_id);
  const redirectUri = firstValue(params.redirect_uri);
  const uris = decodeClient(clientId);
  if (!uris) return { ok: false, message: "Aplicativo desconhecido." };
  if (typeof redirectUri !== "string" || !uris.includes(redirectUri))
    return { ok: false, message: "Endereço de retorno não autorizado." };
  if (firstValue(params.response_type) !== "code")
    return { ok: false, message: "Tipo de resposta não suportado." };
  const challenge = firstValue(params.code_challenge);
  if (firstValue(params.code_challenge_method) !== "S256" || !isValidChallenge(challenge))
    return { ok: false, message: "Pedido sem PKCE S256." };
  const resource = firstValue(params.resource);
  if (!resourceMatches(resource, base))
    return { ok: false, message: "Recurso pedido não é este Kanban." };
  const state = firstValue(params.state);
  return {
    ok: true,
    clientId: clientId as string,
    redirectUri,
    challenge,
    resource: typeof resource === "string" && resource ? resource : null,
    state: typeof state === "string" ? state : null,
  };
}

function redirectWith(redirectUri: string, values: Record<string, string | null>) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(values)) if (v !== null) url.searchParams.set(k, v);
  return url.toString();
}

export default withRateLimit(
  { points: 60, duration: 60 },
  async (req: NextApiRequest, res: NextApiResponse) => {
    res.setHeader("Cache-Control", "no-store");
    const base = oauthBaseUrl();
    if (!base) return res.status(404).json({ error: "Not found" });

    if (req.method === "GET") {
      const checked = check(req.query, base);
      if (!checked.ok) return res.status(400).json({ error: checked.message });
      const user = await cookieSessionUser(req);
      return res.status(200).json({
        user: user ? { name: user.name, email: user.email } : null,
        app: new URL(checked.redirectUri).hostname,
        days: TOKEN_DAYS,
        defaultDays: DEFAULT_TOKEN_DAYS,
      });
    }

    if (req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Method not allowed" });
    }

    // Custom header + same origin: a cross-site form cannot approve for the user.
    const origin = req.headers.origin;
    if (req.headers["x-kan-oauth"] !== "1" || (origin && origin !== new URL(base).origin))
      return res.status(403).json({ error: "Pedido recusado." });

    const user = await cookieSessionUser(req);
    if (!user) return res.status(401).json({ error: "Entre no Kanban para continuar." });

    const body = (req.body ?? {}) as AuthorizeParams & { approve?: unknown; days?: unknown };
    const checked = check(body, base);
    if (!checked.ok) return res.status(400).json({ error: checked.message });

    if (body.approve !== true)
      return res.status(200).json({
        redirect: redirectWith(checked.redirectUri, {
          error: "access_denied",
          state: checked.state,
        }),
      });

    const days = TOKEN_DAYS.includes(body.days as (typeof TOKEN_DAYS)[number])
      ? (body.days as number)
      : DEFAULT_TOKEN_DAYS;
    const code = sealCode(
      {
        userId: user.id,
        clientId: checked.clientId,
        redirectUri: checked.redirectUri,
        codeChallenge: checked.challenge,
        resource: checked.resource,
        days,
      },
      oauthSecret(),
    );
    return res.status(200).json({
      redirect: redirectWith(checked.redirectUri, { code, state: checked.state, iss: base }),
    });
  },
);
