import type { NextRequest } from "next/server";
import { startGeneration } from "@/lib/accounts";
import { fail, ok, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 生成前登记并扣 1 次额度 */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as { pack?: string; styleId?: string };
  const pack = body.pack === "headshot" ? "headshot" : "portrait";
  const styleId = String(body.styleId || "");
  if (!styleId) return fail(400, "INVALID_PAYLOAD", "缺少 styleId");
  const started = await startGeneration(auth.user, pack, styleId);
  if (!started) return fail(402, "NO_CREDITS", "额度用完了，开通后继续拍");
  return ok(started);
}
