import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { TOOLS, TOOLS_BY_NAME } from "@/lib/mcp/tools";

/**
 * Syla's remote MCP server.
 *
 * Streamable HTTP transport: a single POST endpoint speaking JSON-RPC 2.0.
 * Claude and ChatGPT both fetch this from their own infrastructure, which is
 * why it has to be publicly reachable and cannot be protected by anything that
 * expects a browser session.
 *
 * Auth is a per-user secret in the URL path. That is deliberate demo-stage
 * debt, tracked as task 23: both clients accept it today, and real OAuth 2.1
 * with dynamic client registration (task 32) replaces it before anyone outside
 * the private beta connects. The secret is stored hashed and is revocable.
 */

export const maxDuration = 60;

const PROTOCOL_VERSION = "2025-06-18";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

type JsonRpcId = string | number | null;

function ok(id: JsonRpcId, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id, result }, { headers: CORS });
}

function fail(id: JsonRpcId, code: number, message: string) {
  return NextResponse.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers: CORS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * Some clients probe with GET before opening a session. Answer plainly rather
 * than 404ing, which reads as a broken URL during setup.
 */
export async function GET() {
  return NextResponse.json(
    { name: "syla", version: "0.1.0", transport: "streamable-http", methods: ["POST"] },
    { headers: CORS }
  );
}

async function resolveGrant(token: string): Promise<{ userId: string; grantId: string } | null> {
  if (!token || token.length < 32) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("mcp_grants")
    .select("id, user_id, revoked_at, users!inner(access_status)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();

  if (!data || data.revoked_at) return null;

  // Same gate as everywhere else: authentication is not entitlement, and a
  // revoked beta account must lose its assistant connections too.
  const owner = data.users as unknown;
  const status = Array.isArray(owner)
    ? (owner[0] as { access_status?: string } | undefined)?.access_status
    : (owner as { access_status?: string } | null)?.access_status;
  if (status !== "approved") return null;

  void admin
    .from("mcp_grants")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id)
    .then(() => undefined);

  return { userId: data.user_id, grantId: data.id };
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  let body: { jsonrpc?: string; id?: JsonRpcId; method?: string; params?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return fail(null, -32700, "Parse error");
  }

  const id = body.id ?? null;
  const method = body.method ?? "";

  // Notifications carry no id and expect no response body.
  const isNotification = body.id === undefined;

  const grant = await resolveGrant(token);
  if (!grant) {
    return fail(id, -32001, "This Syla connection is not valid. Reconnect it from your Syla settings.");
  }

  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "syla", version: "0.1.0" },
        instructions:
          "Syla holds this student's real course material from Canvas: lecture slides, " +
          "assignments, announcements, and syllabi. Use get_upcoming_assignments for anything " +
          "about deadlines or grades, because those are exact records. Use " +
          "search_course_materials for concepts and explanations, and cite the file and page " +
          "number it returns. If coverage shows Syla has nothing relevant, say so rather than " +
          "answering from general knowledge.",
      });

    case "notifications/initialized":
      return new NextResponse(null, { status: 202, headers: CORS });

    case "ping":
      return ok(id, {});

    case "tools/list":
      return ok(id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });

    case "tools/call": {
      const name = String(body.params?.name ?? "");
      const tool = TOOLS_BY_NAME.get(name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${name}`);

      const args = (body.params?.arguments as Record<string, unknown>) ?? {};

      try {
        const result = await tool.handler(args, { userId: grant.userId });
        return ok(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        });
      } catch (e) {
        // Reported as a tool error rather than a protocol error, so the model
        // can tell the student something went wrong and try a different tool
        // instead of the whole connection appearing broken.
        return ok(id, {
          content: [{ type: "text", text: `Tool failed: ${(e as Error).message}` }],
          isError: true,
        });
      }
    }

    default:
      if (isNotification) return new NextResponse(null, { status: 202, headers: CORS });
      return fail(id, -32601, `Method not found: ${method}`);
  }
}
