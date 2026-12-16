import { McpServer } from "@modelcontextprotocol/server";
import { guard, readOnly, registerGenaraTools, SERVER_INSTRUCTIONS as SHARED_INSTRUCTIONS } from "@genara-io/mcp-core";
import type { Backend } from "./backend";

export const SERVER_INSTRUCTIONS = `${SHARED_INSTRUCTIONS} projectId is a project id or slug from list_projects.`;

// The templates this installation ships, blank first as the default.
const PROJECT_TEMPLATES = ["blank", "portfolio-pulse"] as const;

export function createServer(backend: Backend, registered?: string[]): McpServer {
  const server = new McpServer({ name: "genara-oss", version: "1.0.0" }, { instructions: SERVER_INSTRUCTIONS });
  const { tool } = registerGenaraTools(server, {
    readBackend: () => backend,
    projectTemplates: PROJECT_TEMPLATES,
    scopeSentences: false,
    projectsText: "Every project of this installation.",
    ...(registered ? { registered } : {}),
  });

  tool(
    "whoami",
    {
      title: "Local user",
      description: "Genara OSS has one person and no accounts: every tool may read and write everything.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () => guard(async () => ({ userId: "local", apiBase: backend.who.apiBase, reach: { projects: "every project", writes: true } })),
  );

  return server;
}

// Counted, never written down: a literal here goes stale.
export function listToolNames(backend: Backend): string[] {
  const registered: string[] = [];
  createServer(backend, registered);
  return registered;
}
