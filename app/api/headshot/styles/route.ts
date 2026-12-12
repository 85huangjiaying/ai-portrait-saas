import { NextResponse } from "next/server";
import {
  BEAUTIFY_LABEL,
  HEADSHOT_ASPECTS,
  HEADSHOT_PACK_DIR,
  loadHeadshotStyles,
  toHeadshotSummary,
} from "@/lib/headshot/pack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const styles = loadHeadshotStyles().map(toHeadshotSummary);

  return NextResponse.json({
    ok: true,
    data: {
      pack: "exec-headshot",
      source: "https://github.com/Vivixiao980/exec-headshot-skill",
      skillDir: HEADSHOT_PACK_DIR,
      count: styles.length,
      aspects: HEADSHOT_ASPECTS,
      beautifyLevels: (Object.keys(BEAUTIFY_LABEL) as Array<keyof typeof BEAUTIFY_LABEL>).map((k) => ({
        value: k,
        label: BEAUTIFY_LABEL[k],
      })),
      styles,
    },
  });
}
