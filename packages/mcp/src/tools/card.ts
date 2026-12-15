import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { KanClient } from "../client.js";

export const CARD_PRIORITIES = ["urgent", "high", "normal", "low"] as const;
// "dados" and "tecnologia" are still accepted by the API but were retired.
export const CARD_AREAS = [
  "produto",
  "risco",
  "sportbook",
  "cassino",
  "atendimento",
  "criativo",
  "crm",
  "afiliado",
  "financeiro",
  "marketing",
  "diretoria",
  "administrativo",
] as const;
export const CARD_TYPES = ["bug", "improvement"] as const;

export function registerCardTools(server: McpServer, client: KanClient): void {
  server.tool(
    "create_card",
    "Create a new card in a list",
    {
      listPublicId: z.string().describe("The list's public ID"),
      title: z.string().describe("Card title"),
      description: z
        .string()
        .optional()
        .describe("Card description (markdown supported)"),
      dueDate: z.string().optional().describe("Due date in ISO 8601 format"),
      labelPublicIds: z
        .array(z.string())
        .optional()
        .describe("Public IDs of labels to attach"),
      memberPublicIds: z
        .array(z.string())
        .optional()
        .describe("Public IDs of workspace members to assign"),
      position: z
        .enum(["start", "end"])
        .optional()
        .describe("Where to insert the card in the list (default: end)"),
      priority: z
        .enum(CARD_PRIORITIES)
        .optional()
        .describe("Priority (default normal)"),
      area: z
        .enum(CARD_AREAS)
        .optional()
        .describe("Responsible area. Required by the web screen, so always send it when known."),
      type: z.enum(CARD_TYPES).optional().describe("Card type"),
    },
    async ({
      listPublicId,
      title,
      description,
      dueDate,
      labelPublicIds,
      memberPublicIds,
      position,
      priority,
      area,
      type,
    }) => {
      const data = await client.request("POST", "/cards", {
        listPublicId,
        title,
        description,
        dueDate,
        labelPublicIds: labelPublicIds ?? [],
        memberPublicIds: memberPublicIds ?? [],
        position: position ?? "end",
        priority,
        area,
        type,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "get_card",
    "Get full details of a card including comments, checklists, labels and members",
    { cardPublicId: z.string().describe("The card's public ID") },
    async ({ cardPublicId }) => {
      const data = await client.request("GET", `/cards/${cardPublicId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "update_card",
    "Update a card's title, description, due date, priority, area or type, or move it to another list. Moving into a blocked, validation or done list requires a comment.",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      title: z.string().optional().describe("New card title"),
      description: z.string().optional().describe("New description"),
      dueDate: z
        .string()
        .nullable()
        .optional()
        .describe("Due date in ISO 8601, or null to clear"),
      listPublicId: z
        .string()
        .optional()
        .describe("Move card to this list (public ID)"),
      index: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("New position inside the list"),
      priority: z
        .enum(CARD_PRIORITIES)
        .optional()
        .describe("Priority (default normal)"),
      area: z
        .enum(CARD_AREAS)
        .optional()
        .describe("Responsible area. Required by the web screen, so always send it when known."),
      type: z.enum(CARD_TYPES).optional().describe("Card type"),
      comment: z
        .string()
        .optional()
        .describe(
          "Comment saved with the change. Required when moving into a blocked, validation or done list.",
        ),
    },
    async ({
      cardPublicId,
      title,
      description,
      dueDate,
      listPublicId,
      index,
      priority,
      area,
      type,
      comment,
    }) => {
      const data = await client.request("PUT", `/cards/${cardPublicId}`, {
        title,
        description,
        dueDate,
        listPublicId,
        index,
        priority,
        area,
        type,
        comment,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "delete_card",
    "Delete a card (soft delete)",
    { cardPublicId: z.string().describe("The card's public ID") },
    async ({ cardPublicId }) => {
      const data = await client.request("DELETE", `/cards/${cardPublicId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "duplicate_card",
    "Duplicate a card to the same or a different list",
    {
      cardPublicId: z.string().describe("The card's public ID to duplicate"),
      targetListPublicId: z
        .string()
        .optional()
        .describe("Target list public ID (defaults to same list)"),
      copyLabels: z
        .boolean()
        .optional()
        .default(true)
        .describe("Copy labels to the duplicate"),
      copyMembers: z
        .boolean()
        .optional()
        .default(true)
        .describe("Copy assigned members to the duplicate"),
      copyChecklists: z
        .boolean()
        .optional()
        .default(true)
        .describe("Copy checklists to the duplicate"),
    },
    async ({
      cardPublicId,
      targetListPublicId,
      copyLabels = true,
      copyMembers = true,
      copyChecklists = true,
    }) => {
      let listPublicId = targetListPublicId;
      if (!listPublicId) {
        const card = await client.request<{ list: { publicId: string } }>(
          "GET",
          `/cards/${cardPublicId}`,
        );
        listPublicId = card.list.publicId;
      }

      const data = await client.request(
        "POST",
        `/cards/${cardPublicId}/duplicate`,
        {
          listPublicId,
          copyLabels,
          copyMembers,
          copyChecklists,
        },
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "get_card_activities",
    "Get the activity history of a card",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      cursor: z
        .string()
        .optional()
        .describe("Pagination cursor from a previous response"),
    },
    async ({ cardPublicId, cursor }) => {
      const params = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const data = await client.request(
        "GET",
        `/cards/${cardPublicId}/activities${params}`,
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "add_card_comment",
    "Add a comment to a card",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      content: z.string().describe("Comment text"),
    },
    async ({ cardPublicId, content }) => {
      const data = await client.request(
        "POST",
        `/cards/${cardPublicId}/comments`,
        { comment: content },
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "update_card_comment",
    "Update the text of an existing comment",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      commentPublicId: z.string().describe("The comment's public ID"),
      content: z.string().describe("New comment text"),
    },
    async ({ cardPublicId, commentPublicId, content }) => {
      const data = await client.request(
        "PUT",
        `/cards/${cardPublicId}/comments/${commentPublicId}`,
        { comment: content },
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "delete_card_comment",
    "Delete a comment from a card",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      commentPublicId: z.string().describe("The comment's public ID"),
    },
    async ({ cardPublicId, commentPublicId }) => {
      const data = await client.request(
        "DELETE",
        `/cards/${cardPublicId}/comments/${commentPublicId}`,
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "toggle_card_label",
    "Add or remove a label on a card (toggles if already present)",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      labelPublicId: z.string().describe("The label's public ID"),
    },
    async ({ cardPublicId, labelPublicId }) => {
      const data = await client.request(
        "PUT",
        `/cards/${cardPublicId}/labels/${labelPublicId}`,
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );

  server.tool(
    "toggle_card_member",
    "Add or remove a member assignment on a card (toggles if already assigned)",
    {
      cardPublicId: z.string().describe("The card's public ID"),
      memberPublicId: z
        .string()
        .describe("The workspace member's public ID"),
    },
    async ({ cardPublicId, memberPublicId }) => {
      const data = await client.request(
        "PUT",
        `/cards/${cardPublicId}/members/${memberPublicId}`,
      );
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
      };
    },
  );
}
