import type { NextRequest } from "next/server";
import { PLANS, redeemCode, type PlanId } from "@/lib/accounts";
import { fail, ok, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as { code?: string };
  const code = String(body.code || "").trim();
  if (!code) return fail(400, "INVALID_CODE", "请输入兑换码");
  const result = await redeemCode(auth.user, code);
  if ("error" in result) return fail(400, "REDEEM_FAILED", result.error);
  return ok({
    credits: result.credits,
    plan: result.plan,
    planName: PLANS[result.plan as PlanId]?.name || result.plan,
  });
}
