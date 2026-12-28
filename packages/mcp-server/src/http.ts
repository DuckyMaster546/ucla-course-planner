#!/usr/bin/env tsx
/**
 * Streamable HTTP transport — for remote hosting so students can paste one
 * https URL into Claude / ChatGPT / Gemini / Grok custom-connector settings.
 *
 * Stateless by design: a fresh server+transport per request, plan data is
 * passed in/out per call and never stored. Read-only public catalog data, so
 * no auth. Deploy behind HTTPS (any Node host / container); set PORT.
 * Local test: npm run mcp:http  ->  http://localhost:3001/mcp
 */
import { createServer as createHttpServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";

const PORT = Number(process.env.PORT ?? 3001);
const PATH = process.env.MCP_PATH ?? "/mcp";

const httpServer = createHttpServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "ucla-course-planner-mcp" }));
    return;
  }
  if (url.pathname !== PATH) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: `Not found. MCP endpoint is ${PATH}` }));
    return;
  }

  // Stateless mode: no session id, JSON responses. Safe for read-only tools.
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = createServer();
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    console.error("MCP HTTP error:", err);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        }),
      );
    }
  }
});

httpServer.listen(PORT, () => {
  console.error(`ucla-course-planner MCP server (Streamable HTTP) on :${PORT}${PATH}`);
});
