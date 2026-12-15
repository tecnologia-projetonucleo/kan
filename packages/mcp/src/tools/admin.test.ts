import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it, vi } from "vitest";

import type { KanClient } from "../client.js";
import { registerAdminTools } from "./admin.js";
import { registerCardTools } from "./card.js";

function setup(register: (server: McpServer, client: KanClient) => void) {
  const tools = new Map<string, (args: unknown) => unknown>();
  const server = {
    tool: (name: string, ...args: unknown[]) => {
      tools.set(name, args.at(-1) as (args: unknown) => unknown);
    },
  } as unknown as McpServer;
  const request = vi.fn().mockResolvedValue({ ok: true });
  register(server, { request });
  return { tools, request };
}

describe("admin tools", () => {
  it("creates a webhook in the workspace", async () => {
    const { tools, request } = setup(registerAdminTools);
    await tools.get("create_webhook")?.({
      workspacePublicId: "ws-123456789",
      name: "Slack",
      url: "https://hooks.example.com/x",
      events: ["card.created"],
    });
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/workspaces/ws-123456789/webhooks",
      { name: "Slack", url: "https://hooks.example.com/x", events: ["card.created"] },
    );
  });

  it("turns a webhook off", async () => {
    const { tools, request } = setup(registerAdminTools);
    await tools.get("update_webhook")?.({
      workspacePublicId: "ws-123456789",
      webhookPublicId: "wh-123456789",
      active: false,
    });
    expect(request).toHaveBeenCalledWith(
      "PUT",
      "/workspaces/ws-123456789/webhooks/wh-123456789",
      { active: false },
    );
  });

  it("grants a permission to a member", async () => {
    const { tools, request } = setup(registerAdminTools);
    await tools.get("grant_member_permission")?.({
      workspacePublicId: "ws-123456789",
      memberPublicId: "mb-123456789",
      permission: "board:create",
    });
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/workspaces/ws-123456789/members/mb-123456789/permissions/grant",
      { permission: "board:create" },
    );
  });

  it("archives a workspace by default", async () => {
    const { tools, request } = setup(registerAdminTools);
    await tools.get("archive_workspace")?.({ workspacePublicId: "ws-123456789" });
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/workspaces/ws-123456789/archive",
      { archived: true },
    );
  });
});

describe("card fields", () => {
  it("sends priority, area and type when creating a card", async () => {
    const { tools, request } = setup(registerCardTools);
    await tools.get("create_card")?.({
      listPublicId: "ls-123456789",
      title: "Story",
      priority: "high",
      area: "produto",
      type: "bug",
    });
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/cards",
      expect.objectContaining({ priority: "high", area: "produto", type: "bug" }),
    );
  });

  it("sends the comment required to move a card into a done list", async () => {
    const { tools, request } = setup(registerCardTools);
    await tools.get("update_card")?.({
      cardPublicId: "cd-123456789",
      listPublicId: "ls-123456789",
      comment: "Entregue",
    });
    expect(request).toHaveBeenCalledWith(
      "PUT",
      "/cards/cd-123456789",
      expect.objectContaining({ listPublicId: "ls-123456789", comment: "Entregue" }),
    );
  });
});
