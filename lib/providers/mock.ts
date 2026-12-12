import fs from "node:fs";
import path from "node:path";
import type { GenerateArgs, GenerateOutput } from "./types";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 演示模式：不调用真实模型，用预置样张模拟出图。
 * 节日写真走 public/samples/{styleId}-{n}.jpg；职业照 Skill 走 public/headshots/{styleId}.jpg。
 */
export async function mockGenerate(args: GenerateArgs): Promise<GenerateOutput> {
  await delay(1600 + Math.random() * 1400);
  const sample = path.join(process.cwd(), "public", "samples", `${args.styleId}-${(args.index % 4) + 1}.jpg`);
  if (fs.existsSync(sample)) {
    return { url: `/samples/${args.styleId}-${(args.index % 4) + 1}.jpg`, model: "demo-sample" };
  }
  return { url: `/headshots/${args.styleId}.jpg`, model: "demo-sample" };
}
