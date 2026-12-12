import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { ok, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const rows = await query(
    `SELECT id, pack, style_id, style_name, results,
            (EXTRACT(EPOCH FROM created_at) * 1000)::bigint AS time
     FROM generations
     WHERE user_id=$1 AND status='done' AND results IS NOT NULL
     ORDER BY created_at DESC LIMIT 20`,
    [auth.user.id],
  );
  return ok({ history: rows });
}
