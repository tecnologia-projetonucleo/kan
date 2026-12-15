import type { NextApiRequest, NextApiResponse } from "next";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { env } from "next-runtime-env";

import type { KanClient } from "@kan.bn/mcp/client";
import { withApiLogging } from "@kan/api/utils/apiLogging";
import { getApiToken } from "@kan/api/utils/apiToken";
import { publicBaseUrl } from "@kan/api/utils/mcpOAuth";
import {
  getCachedPaidWorkspaceEligibility,
  setCachedPaidWorkspaceEligibility,
} from "@kan/api/utils/paidWorkspaceCache";
import { createKanMcpServer } from "@kan.bn/mcp";
import { createKanClient, KanApiError } from "@kan.bn/mcp/client";
import { isPaidWorkspacePlan } from "@kan/shared/utils";

interface WorkspaceMembership {
  workspace: { plan: string };
}

async function hasPaidWorkspace(
  client: KanClient,
  apiToken: string,
): Promise<boolean> {
  if (await getCachedPaidWorkspaceEligibility(apiToken)) {
    return true;
  }

  const memberships = await client.request<WorkspaceMembership[]>(
    "GET",
    "/workspaces",
  );
  const eligible = memberships.some((m) =>
    isPaidWorkspacePlan(m.workspace.plan),
  );

  if (eligible) {
    await setCachedPaidWorkspaceEligibility(apiToken);
  }

  return eligible;
}

// Points OAuth clients (claude.ai) to the login described at /.well-known.
function unauthorized(res: NextApiResponse, error: string, invalidToken: boolean) {
  const base = publicBaseUrl(env("NEXT_PUBLIC_BASE_URL"));
  const parts = ['Bearer realm="kan"'];
  if (invalidToken) parts.push('error="invalid_token"');
  if (base)
    parts.push(
      `resource_metadata="${base}/.well-known/oauth-protected-resource/api/mcp"`,
    );
  res.setHeader("WWW-Authenticate", parts.join(", "));
  res.status(401).json({ error });
}

// A revoked or expired key must answer 401 at the HTTP level so clients log in
// again, instead of failing inside every tool call. Checked at most once a minute.
const globalForTokens = globalThis as unknown as {
  kanMcpValidTokens?: Map<string, number>;
};

async function tokenIsValid(client: KanClient, apiToken: string) {
  const cache = (globalForTokens.kanMcpValidTokens ??= new Map());
  const now = Date.now();
  if ((cache.get(apiToken) ?? 0) > now) return true;
  try {
    await client.request("GET", "/users/me");
  } catch (error) {
    if (error instanceof KanApiError && error.status === 401) return false;
    throw error;
  }
  if (cache.size > 1000) cache.clear();
  cache.set(apiToken, now + 60_000);
  return true;
}

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const apiToken = getApiToken(req);
  if (!apiToken) {
    unauthorized(res, "Missing API key", false);
    return;
  }

  const rawBaseUrl = env("NEXT_PUBLIC_BASE_URL");
  if (!rawBaseUrl) {
    res.status(500).json({ error: "NEXT_PUBLIC_BASE_URL is not configured" });
    return;
  }
  const baseUrl = rawBaseUrl.replace(/\/$/, "");

  const client = createKanClient({ baseUrl, apiToken });

  // On Kan Cloud the plan check below already answers 401 for a bad key.
  if (
    env("NEXT_PUBLIC_KAN_ENV") !== "cloud" &&
    !(await tokenIsValid(client, apiToken))
  ) {
    unauthorized(res, "Invalid API key", true);
    return;
  }

  if (env("NEXT_PUBLIC_KAN_ENV") === "cloud") {
    let eligible: boolean;
    try {
      eligible = await hasPaidWorkspace(client, apiToken);
    } catch (error) {
      if (error instanceof KanApiError && error.status === 401) {
        unauthorized(res, "Invalid API key", true);
        return;
      }
      if (error instanceof KanApiError && error.status === 429) {
        res.status(429).json({ error: error.message });
        return;
      }
      throw error;
    }
    if (!eligible) {
      res.status(403).json({
        error:
          "The hosted MCP server requires a Team, Pro, or Enterprise workspace plan.",
      });
      return;
    }
  }

  const server = createKanMcpServer(client);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}

export default withApiLogging(handler, { transport: "mcp" });
