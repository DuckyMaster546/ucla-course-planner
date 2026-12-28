/**
 * Health check for the hosted MCP endpoint (same payload as the standalone
 * `npm run mcp:http` server). Stateless: returns a constant.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Cache-Control": "no-store",
};

export function GET() {
  return Response.json({ ok: true, service: "ucla-course-planner-mcp" }, { headers: CORS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
