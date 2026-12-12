import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { fail, ok, requireAdmin } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 管理：用户列表 */
export async function GET(request: NextRequest) {
  if (!requireAdmin(request)) return fail(401, "ADMIN_REQUIRED", "管理码不对");
  const rows = await query(
    `SELECT id, phone, credits, member_plan, member_until, created_at,
            (SELECT count(*)::int FROM generations g WHERE g.user_id=users.id AND g.status='done') AS generations
     FROM users ORDER BY created_at DESC LIMIT 200`,
  );
  return ok({ users: rows });
}

/** 管理：手动加减积分 */
export async function POST(request: NextRequest) {
  if (!requireAdmin(request)) return fail(401, "ADMIN_REQUIRED", "管理码不对");
  const body = (await request.json().catch(() => ({}))) as { userId?: number; delta?: number };
  const delta = Math.floor(Number(body.delta) || 0);
  if (!body.userId || delta === 0) return fail(400, "INVALID_PAYLOAD", "参数不对");
  const rows = await query<{ credits: number }>(
    "UPDATE users SET credits=GREATEST(0, credits+$2) WHERE id=$1 RETURNING credits",
    [body.userId, delta],
  );
  if (!rows[0]) return fail(404, "USER_NOT_FOUND", "用户不存在");
  await query("INSERT INTO credit_ledger (user_id, delta, reason) VALUES ($1,$2,'admin_adjust')", [
    body.userId,
    delta,
  ]);
  return ok({ credits: rows[0].credits });
}
