#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createAgentsOnlyServer } from "./server.js";

async function main(): Promise<void> {
  const server = createAgentsOnlyServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`agentsonly-mcp failed to start: ${message}`);
  process.exit(1);
});
