import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { KanClient } from "../client.js";

// Workspace administration that the REST API offers but the upstream tools
// did not: webhooks, member permissions, archiving and moving boards.

export const WEBHOOK_EVENTS = [
  "card.created",
  "card.updated",
  "card.moved",
  "card.deleted",
  "card.assigned",
  "card.mentioned",
] as const;

export const PERMISSIONS = [
  "workspace:view",
  "workspace:edit",
  "workspace:delete",
  "workspace:manage",
  "board:view",
  "board:create",
  "board:edit",
  "board:delete",
  "list:view",
  "list:create",
  "list:edit",
  "list:delete",
  "card:view",
  "card:create",
  "card:edit",
  "card:delete",
  "comment:view",
  "comment:create",
  "comment:edit",
  "comment:delete",
  "member:view",
  "member:invite",
  "member:edit",
  "member:remove",
] as const;

const text = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

const httpsUrl = z
  .string()
  .url()
  .refine((u) => u.startsWith("https://"), "The URL must use https");

export function registerAdminTools(server: McpServer, client: KanClient): void {
  const ws = z.string().describe("The workspace's public ID");
  const member = z
    .string()
    .describe("The workspace member's public ID (from get_workspace)");
  const hook = (workspacePublicId: string, webhookPublicId?: string) =>
    `/workspaces/${workspacePublicId}/webhooks${webhookPublicId ? `/${webhookPublicId}` : ""}`;
  const memberPath = (workspacePublicId: string, memberPublicId: string) =>
    `/workspaces/${workspacePublicId}/members/${memberPublicId}`;

  server.tool(
    "list_webhooks",
    "List the webhooks (integrations) of a workspace. Needs workspace admin.",
    { workspacePublicId: ws },
    async ({ workspacePublicId }) =>
      text(await client.request("GET", hook(workspacePublicId))),
  );

  server.tool(
    "create_webhook",
    "Create a webhook (integration) that POSTs card events to an HTTPS URL. Needs workspace admin. List webhooks first to avoid duplicates; only create it when the user gave the URL.",
    {
      workspacePublicId: ws,
      name: z.string().min(1).max(255).describe("Webhook name"),
      url: httpsUrl.describe("HTTPS URL that receives the events"),
      events: z
        .array(z.enum(WEBHOOK_EVENTS))
        .min(1)
        .describe("Events to send"),
      secret: z
        .string()
        .max(512)
        .optional()
        .describe("Signing secret. Only send it when the user provided one."),
    },
    async ({ workspacePublicId, ...body }) =>
      text(await client.request("POST", hook(workspacePublicId), body)),
  );

  server.tool(
    "update_webhook",
    "Change a webhook's name, URL, events or secret, or turn it off (active=false) and on.",
    {
      workspacePublicId: ws,
      webhookPublicId: z.string().describe("The webhook's public ID"),
      name: z.string().min(1).max(255).optional(),
      url: httpsUrl.optional(),
      events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional(),
      secret: z.string().max(512).optional(),
      active: z.boolean().optional(),
    },
    async ({ workspacePublicId, webhookPublicId, ...body }) =>
      text(
        await client.request(
          "PUT",
          hook(workspacePublicId, webhookPublicId),
          body,
        ),
      ),
  );

  server.tool(
    "test_webhook",
    "Send a test event to a webhook and return the HTTP status it got.",
    {
      workspacePublicId: ws,
      webhookPublicId: z.string().describe("The webhook's public ID"),
    },
    async ({ workspacePublicId, webhookPublicId }) =>
      text(
        await client.request(
          "POST",
          `${hook(workspacePublicId, webhookPublicId)}/test`,
        ),
      ),
  );

  server.tool(
    "delete_webhook",
    "Permanently delete a webhook. Prefer update_webhook with active=false. Only when the user explicitly asked, after confirming.",
    {
      workspacePublicId: ws,
      webhookPublicId: z.string().describe("The webhook's public ID"),
    },
    async ({ workspacePublicId, webhookPublicId }) =>
      text(
        await client.request(
          "DELETE",
          hook(workspacePublicId, webhookPublicId),
        ),
      ),
  );

  server.tool(
    "get_member_permissions",
    "Show the permissions of a workspace member.",
    { workspacePublicId: ws, memberPublicId: member },
    async ({ workspacePublicId, memberPublicId }) =>
      text(
        await client.request(
          "GET",
          `${memberPath(workspacePublicId, memberPublicId)}/permissions`,
        ),
      ),
  );

  server.tool(
    "grant_member_permission",
    "Grant one permission to a workspace member.",
    {
      workspacePublicId: ws,
      memberPublicId: member,
      permission: z.enum(PERMISSIONS),
    },
    async ({ workspacePublicId, memberPublicId, permission }) =>
      text(
        await client.request(
          "POST",
          `${memberPath(workspacePublicId, memberPublicId)}/permissions/grant`,
          { permission },
        ),
      ),
  );

  server.tool(
    "revoke_member_permission",
    "Revoke one permission from a workspace member.",
    {
      workspacePublicId: ws,
      memberPublicId: member,
      permission: z.enum(PERMISSIONS),
    },
    async ({ workspacePublicId, memberPublicId, permission }) =>
      text(
        await client.request(
          "POST",
          `${memberPath(workspacePublicId, memberPublicId)}/permissions/revoke`,
          { permission },
        ),
      ),
  );

  server.tool(
    "reset_member_permissions",
    "Reset a workspace member to the default permissions of their role.",
    { workspacePublicId: ws, memberPublicId: member },
    async ({ workspacePublicId, memberPublicId }) =>
      text(
        await client.request(
          "POST",
          `${memberPath(workspacePublicId, memberPublicId)}/permissions/reset`,
        ),
      ),
  );

  server.tool(
    "archive_workspace",
    "Archive a workspace (hidden from everyone, can be restored) or restore it with archived=false. Confirm with the user first.",
    {
      workspacePublicId: ws,
      archived: z
        .boolean()
        .optional()
        .default(true)
        .describe("true to archive (default), false to restore"),
    },
    async ({ workspacePublicId, archived = true }) =>
      text(
        await client.request(
          "POST",
          `/workspaces/${workspacePublicId}/archive`,
          { archived },
        ),
      ),
  );

  server.tool(
    "move_board",
    "Move a board to another workspace.",
    {
      boardPublicId: z.string().describe("The board's public ID"),
      targetWorkspacePublicId: z
        .string()
        .describe("Destination workspace public ID"),
    },
    async ({ boardPublicId, targetWorkspacePublicId }) =>
      text(
        await client.request("POST", `/boards/${boardPublicId}/move`, {
          targetWorkspacePublicId,
        }),
      ),
  );
}
