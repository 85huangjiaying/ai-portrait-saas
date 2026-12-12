import { NextResponse } from "next/server";
import { loadSkills, toSummary } from "@/lib/skills";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const skills = loadSkills().filter((s) => s.enabled);
  return NextResponse.json({
    ok: true,
    data: {
      styles: skills.map(toSummary),
      count: skills.length,
    },
  });
}
