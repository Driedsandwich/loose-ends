import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { NAME } from "./config.js";
import { handoverInputSchema, handoverOutputSchema } from "./contracts.js";
import { checkHandover } from "./index.js";
import { runningDirectly } from "./main.js";

export function createHandoverMcpServer(): McpServer {
  const server = new McpServer({ name: "loose-ends", title: NAME, version: "1.0.0" });
  server.registerTool("handover_check", {
    title: NAME + " handover check",
    description: "Use Loose Ends to check a transcript for missing operational details and return action cards with source spans.",
    inputSchema: handoverInputSchema,
    outputSchema: handoverOutputSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (input) => {
    const output = checkHandover(input);
    return {
      structuredContent: output,
      content: [{ type: "text", text: JSON.stringify(output) }],
    };
  });
  return server;
}

if (runningDirectly(import.meta.url)) {
  createHandoverMcpServer().connect(new StdioServerTransport()).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Unable to start " + NAME + " MCP server");
    process.exitCode = 1;
  });
}
