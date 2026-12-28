#!/usr/bin/env tsx
/**
 * Local stdio transport — for Claude Code/Desktop, Gemini CLI, Cursor, and
 * any MCP client that launches a local server process.
 * Usage: npx tsx packages/mcp-server/src/stdio.ts   (from repo root)
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

const server = createServer();
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("ucla-course-planner MCP server running on stdio");
