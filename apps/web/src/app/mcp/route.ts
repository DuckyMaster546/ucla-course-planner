/**
 * MCP Streamable HTTP endpoint, served from the same deployment as the web app
 * so students can paste https://<domain>/mcp into Claude / ChatGPT / Gemini /
 * Grok / Muse custom-connector settings.
 *
 * Stateless by design (mirrors packages/mcp-server/src/http.ts): a fresh
 * server + transport per request, no session ids, JSON responses. Plan data is
 * passed in/out per call and never stored. Read-only public catalog data, no auth.
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createServer } from "../../../../../packages/mcp-server/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Cache-Control": "no-store",
};

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function handle(req: Request): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  const server = createServer();
  try {
    await server.connect(transport);
    const res = await transport.handleRequest(req);
    return withCors(res);
  } catch (err) {
    console.error("MCP HTTP error:", err);
    return withCors(
      Response.json(
        { jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null },
        { status: 500 },
      ),
    );
  } finally {
    // Close after the response body is produced (JSON responses are complete here).
    void transport.close();
    void server.close();
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
