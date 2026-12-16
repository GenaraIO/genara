import { describe, expect, test } from "bun:test";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { DESCRIPTION_LIMIT } from "../src/index";
import { createServer, sessionBackend } from "./support";

const backend = sessionBackend({
  apiBase: "https://app.genara.io",
  sessionId: "s",
});

async function listTools(handler: ReturnType<typeof createMcpHandler>) {
  const response = await handler.fetch(
    new Request("http://127.0.0.1:8009/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    }),
  );
  const body = await response.text();
  const frame = body.split("\n").find((line) => line.startsWith("data:"));
  return (
    JSON.parse(frame ? frame.slice(5) : body) as {
      result: { tools: { name: string; description: string }[] };
    }
  ).result.tools;
}

describe("tool descriptions", () => {
  test.each([
    ["with the token scope sentences", {}],
    ["without them", { scopeSentences: false }],
  ])("stay within the limit %s", async (_case, options) => {
    const tools = await listTools(
      createMcpHandler(() => createServer(backend, options)),
    );
    expect(tools.length).toBeGreaterThan(70);
    expect(
      tools
        .filter((tool) => tool.description.length > DESCRIPTION_LIMIT)
        .map((tool) => tool.name),
    ).toEqual([]);
  });
});
