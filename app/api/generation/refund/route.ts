import type { NextRequest } from "next/server";
import { refundGeneration } from "@/lib/accounts";
import { ok, requireUser } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 一套全失败/取消且没出图时退回额度 */
export async function POST(request: NextRequest) {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => ({}))) as { generationId?: string };
  const credits = await refundGeneration(auth.user.id, String(body.generationId || ""));
  return ok({ credits });
}
