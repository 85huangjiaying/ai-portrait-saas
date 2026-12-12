import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { ok, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 生成成功后把结果存进账号历史（换设备可看） */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as {
    generationId?: string;
    styleName?: string;
    results?: unknown;
  };
  const results = Array.isArray(body.results) ? body.results.slice(0, 4) : [];
  await query(
    `UPDATE generations SET status='done', style_name=$3, results=$4::jsonb
     WHERE id=$1 AND user_id=$2 AND status='started'`,
    [
      String(body.generationId || ""),
      auth.user.id,
      String(body.styleName || "").slice(0, 50),
      JSON.stringify(results),
    ],
  );
  return ok({ saved: true });
}
