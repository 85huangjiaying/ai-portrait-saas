import type { NextRequest } from "next/server";
import { makeRedeemCode, PLANS, type PlanId } from "@/lib/accounts";
import { query } from "@/lib/db";
import { fail, ok, requireAdmin } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 管理：批量生成兑换码 */
export async function POST(request: NextRequest) {
  if (!requireAdmin(request)) return fail(401, "ADMIN_REQUIRED", "管理码不对");
  const body = (await request.json().catch(() => ({}))) as { plan?: string; count?: number };
  const plan = String(body.plan || "") as PlanId;
  if (!(plan in PLANS)) return fail(400, "INVALID_PLAN", "套餐不存在");
  const count = Math.min(50, Math.max(1, Math.floor(Number(body.count) || 1)));
  const spec = PLANS[plan];
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = makeRedeemCode();
    await query(
      "INSERT INTO redeem_codes (code, plan, credits, member_days) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING",
      [code, plan, spec.credits, spec.memberDays],
    );
    codes.push(code);
  }
  return ok({ codes, plan, planName: spec.name });
}

/** 管理：兑换码列表 */
export async function GET(request: NextRequest) {
  if (!requireAdmin(request)) return fail(401, "ADMIN_REQUIRED", "管理码不对");
  const rows = await query(
    `SELECT c.code, c.plan, c.credits, c.member_days, c.created_at, c.used_at, u.phone AS used_by_phone
     FROM redeem_codes c LEFT JOIN users u ON u.id=c.used_by
     ORDER BY c.created_at DESC LIMIT 100`,
  );
  return ok({ codes: rows });
}
