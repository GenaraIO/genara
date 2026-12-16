"use client";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { getPublicEnv } from "@/config/runtimeEnv";
import { errorText, hasMessage, translate, type MessageKey } from "@/i18n";
import { requestConfirmation } from "./confirm";
import { buildProxyUrl, loadMcpServers, type McpServerConfig } from "./mcpConfig";
import { refreshProject } from "./queryAccess";
import type { AssistantMode, ToolDefinition, ToolResult } from "./types";

export const MCP_TOOL_PREFIX = "mcp";
export const GENARA_MCP_ID = "genara";

// The assistant works on the project that is open; these reach beyond it.
const GENARA_OUT_OF_SCOPE = new Set(["list_projects", "create_project", "delete_project"]);

export type McpContext = {
  projectId: string;
  mode: AssistantMode;
  shareProjectContext: boolean;
};

type Connection = { client: Client; config: McpServerConfig };

type Route = {
  config: McpServerConfig;
  tool: string;
  readOnly: boolean;
  pinsProject: boolean;
};

const connections = new Map<string, Connection>();
const routes = new Map<string, Route>();
let confirmationCounter = 0;

// Same origin as this page: the program answers MCP itself, so no address or token has to be typed.
export function genaraMcpConfig(): McpServerConfig {
  const url = getPublicEnv().MCP_SERVER_URL.replace(/\/+$/, "");
  return { id: GENARA_MCP_ID, name: "Genara", url, transport: "http", enabled: true };
}

function toolName(configId: string, tool: string): string {
  return `${MCP_TOOL_PREFIX}__${configId.slice(0, 8)}__${tool}`;
}

async function connect(config: McpServerConfig): Promise<Connection> {
  const existing = connections.get(config.id);
  if (existing) return existing;

  const client = new Client({ name: "genara-oss-web", version: "1.0.0" });
  // Own servers go through the proxy, which adds their stored headers; the browser never holds a value.
  const path = config.id === GENARA_MCP_ID ? config.url : buildProxyUrl(config.id);
  const transport = new StreamableHTTPClientTransport(new URL(path, window.location.origin));
  await client.connect(transport);

  const connection = { client, config };
  connections.set(config.id, connection);
  return connection;
}

export function disconnectMcp(configId?: string): void {
  const entries = configId
    ? [connections.get(configId)].filter(Boolean)
    : [...connections.values()];
  for (const entry of entries) {
    void entry?.client.close().catch(() => undefined);
    if (entry) connections.delete(entry.config.id);
  }
}

// projectId is fixed to the open project, so the model never sees it and cannot name another.
function withoutProjectId(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = { ...((schema.properties as Record<string, unknown>) ?? {}) };
  delete properties.projectId;
  const required = Array.isArray(schema.required)
    ? schema.required.filter((key) => key !== "projectId")
    : schema.required;
  return { ...schema, properties, ...(required ? { required } : {}) };
}

async function serversFor(context: McpContext): Promise<McpServerConfig[]> {
  // A program that cannot list its servers still offers the built-in one.
  const own = (await loadMcpServers().catch(() => [])).filter((config) => config.enabled);
  return context.shareProjectContext ? [genaraMcpConfig(), ...own] : own;
}

// A server that is down drops out of the tool list instead of failing the whole conversation.
export async function mcpToolDefinitions(context: McpContext): Promise<ToolDefinition[]> {
  routes.clear();
  const perServer = await Promise.all(
    (await serversFor(context)).map(async (config) => {
      try {
        const { client } = await connect(config);
        const { tools } = await client.listTools();
        const genara = config.id === GENARA_MCP_ID;
        return tools.flatMap((tool) => {
          const readOnly = tool.annotations?.readOnlyHint === true;
          // Read mode offers no write tool at all: a model that cannot see one does not try.
          if (context.mode === "read" && !readOnly) return [];
          if (genara && GENARA_OUT_OF_SCOPE.has(tool.name)) return [];

          const schema = (tool.inputSchema as Record<string, unknown>) ?? {
            type: "object",
            properties: {},
          };
          const pinsProject =
            genara && Boolean((schema.properties as Record<string, unknown>)?.projectId);
          const name = genara ? tool.name : toolName(config.id, tool.name);
          routes.set(name, { config, tool: tool.name, readOnly, pinsProject });
          return [
            {
              type: "function" as const,
              function: {
                name,
                description: genara
                  ? (tool.description ?? tool.name)
                  : `[${config.name}] ${tool.description ?? tool.name}`,
                parameters: pinsProject ? withoutProjectId(schema) : schema,
              },
            },
          ];
        });
      } catch {
        disconnectMcp(config.id);
        return [];
      }
    }),
  );

  return perServer.flat();
}

export function isMcpTool(name: string): boolean {
  return routes.has(name);
}

const humanize = (tool: string) => {
  const words = tool.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

// "create_data_type" reads as "Create data type" / "Datentyp anlegen"; an unknown verb or noun stays humanized.
const toolLabel = (tool: string) => {
  const [verb = "", ...rest] = tool.split("_");
  const noun = rest.join("_");
  const verbKey = `tool.verb.${verb}`;
  const nounKey = `tool.noun.${noun}`;
  if (!hasMessage("assistant", verbKey) || !hasMessage("assistant", nounKey)) return humanize(tool);
  return translate("assistant", "tool.label", {
    verb: translate("assistant", verbKey as MessageKey<"assistant">),
    noun: translate("assistant", nounKey as MessageKey<"assistant">),
  });
};

const argumentLines = (args: Record<string, unknown>): string[] =>
  Object.entries(args)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => {
      const text = typeof value === "string" ? value : JSON.stringify(value);
      return `${key}: ${text.length > 120 ? `${text.slice(0, 117)}…` : text}`;
    })
    .slice(0, 8);

const failure = (code: Parameters<typeof errorText>[0], detail: string): ToolResult => ({
  content: JSON.stringify({ error: detail }),
  display: errorText(code),
  failed: true,
});

export async function executeMcpTool(
  name: string,
  args: Record<string, unknown>,
  context: McpContext,
): Promise<ToolResult> {
  const route = routes.get(name);
  if (!route) return failure("ERR_CLIENT_ASSISTANT_TOOL_FAILED", `Unknown MCP tool "${name}".`);

  const label = route.config.id === GENARA_MCP_ID ? toolLabel(route.tool) : `${route.config.name}: ${route.tool}`;

  if (!route.readOnly) {
    if (context.mode === "read") {
      return failure(
        "ERR_CLIENT_ASSISTANT_WRITES_OFF",
        "Changing the project is switched off in the assistant settings. Do not retry.",
      );
    }
    // Project text can talk a model into a change; in manual mode a human still has to agree.
    if (context.mode === "manual") {
      confirmationCounter += 1;
      const approved = await requestConfirmation({
        id: `mcp-${confirmationCounter}`,
        title: `${label}?`,
        lines: argumentLines(args),
      });
      if (!approved) {
        return {
          content: JSON.stringify({ declined: true }),
          display: errorText("ERR_CLIENT_ASSISTANT_WRITE_DECLINED"),
          failed: true,
        };
      }
    }
  }

  const callArgs = route.pinsProject ? { ...args, projectId: context.projectId } : args;

  try {
    const { client } = await connect(route.config);
    const result = await client.callTool({ name: route.tool, arguments: callArgs });
    const text = (Array.isArray(result.content) ? result.content : [])
      .map((block) => (block.type === "text" ? block.text : `[${block.type}]`))
      .join("\n");
    const content = text || JSON.stringify(result.structuredContent ?? {});

    if (result.isError) {
      return {
        content: JSON.stringify({ error: content }),
        display: `${errorText("ERR_CLIENT_ASSISTANT_TOOL_FAILED")} — ${label}`,
        failed: true,
      };
    }
    if (!route.readOnly) {
      // Past this line the change has happened; a failing refresh is only a stale list.
      await refreshProject(context.projectId).catch(() => undefined);
      return { content, display: label, changed: label };
    }
    return { content, display: label };
  } catch {
    disconnectMcp(route.config.id);
    return failure(
      "ERR_CLIENT_ASSISTANT_MCP_UNAVAILABLE",
      `MCP server "${route.config.name}" did not answer.`,
    );
  }
}

export async function probeMcpServer(config: McpServerConfig): Promise<number> {
  disconnectMcp(config.id);
  const { client } = await connect(config);
  const { tools } = await client.listTools();
  return tools.length;
}
