import { NextResponse } from "next/server";
import { loadSkills } from "@/lib/skills";
import { primaryModel, providerName, refineModel } from "@/lib/providers";
import { llmConfigured, llmModel } from "@/lib/providers/llm";
import { loadHeadshotStyles } from "@/lib/headshot/pack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    data: {
      provider: providerName(),
      modelPrimary: primaryModel(),
      modelRefine: refineModel(),
      llmConfigured: llmConfigured(),
      llmModel: llmConfigured() ? llmModel() : null,
      skillsLoaded: loadSkills().filter((s) => s.enabled).length,
      // 无服务器版没有后台队列，保留字段兼容前端/监控
      queueSize: 0,
      headshotSkillsLoaded: loadHeadshotStyles().length,
      headshotQueueSize: 0,
      maxConcurrency: 6,
    },
  });
}
