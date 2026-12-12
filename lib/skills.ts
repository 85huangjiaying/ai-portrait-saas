import fs from "node:fs";
import path from "node:path";
import type {
  AspectRatio,
  IdentityStrength,
  StyleSkill,
  StyleSummary,
} from "./types";

const SKILLS_DIR = path.join(process.cwd(), "skills");
const VALID_ASPECTS: AspectRatio[] = ["3:4", "1:1", "9:16"];

type SkillCache = { __portraitSkills?: StyleSkill[] };
const globalForSkills = globalThis as unknown as SkillCache;

const IDENTITY_TEXT: Record<IdentityStrength, string> = {
  natural: "保留参考图人物的五官特征与脸型，允许适度美化和妆感调整",
  standard:
    "严格保持参考图人物的脸型、五官比例与骨相，只调整妆造、服装与背景，不能换成另一个人",
  strict:
    "以参考图人物的面部结构为唯一基准，瞳距、鼻型、唇形、下颌线均不可改变，只允许妆造与场景变化",
};

const ASPECT_TEXT: Record<AspectRatio, string> = {
  "3:4": "3:4 竖构图",
  "1:1": "1:1 方形构图，人物居中",
  "9:16": "9:16 竖长构图，留出上下空间",
};

interface RawSkill {
  id?: unknown;
  name?: unknown;
  subtitle?: unknown;
  tags?: unknown;
  cover?: unknown;
  enabled?: unknown;
  order?: unknown;
  aspectRatios?: unknown;
  estimatedSeconds?: unknown;
  promptFile?: unknown;
  params?: unknown;
}

function validate(raw: RawSkill, dirName: string): string | null {
  if (!raw || typeof raw !== "object") return "skill.json 不是合法对象";
  if (raw.id !== dirName) return `id 必须与目录名一致（当前 ${String(raw.id)}）`;
  if (typeof raw.name !== "string" || raw.name.length === 0) return "name 缺失";
  if (raw.name.length > 8) return "name 不能超过 8 个汉字";
  if (typeof raw.subtitle !== "string" || raw.subtitle.length === 0) return "subtitle 缺失";
  if (raw.subtitle.length > 22) return "subtitle 不能超过 22 个汉字";
  if (!Array.isArray(raw.tags) || raw.tags.length === 0) return "tags 至少 1 个";
  if (typeof raw.cover !== "string" || !raw.cover.startsWith("/")) return "cover 必须是以 / 开头的站内路径";
  if (typeof raw.enabled !== "boolean") return "enabled 必须为布尔值";
  if (typeof raw.order !== "number") return "order 必须为数字";
  if (!Array.isArray(raw.aspectRatios) || raw.aspectRatios.length === 0) return "aspectRatios 不能为空";
  for (const a of raw.aspectRatios) {
    if (!VALID_ASPECTS.includes(a as AspectRatio)) return `aspectRatios 含非法值 ${String(a)}`;
  }
  if (typeof raw.estimatedSeconds !== "number" || raw.estimatedSeconds < 10 || raw.estimatedSeconds > 180) {
    return "estimatedSeconds 需在 10–180 之间";
  }
  const params = raw.params as Record<string, unknown> | undefined;
  if (!params || typeof params !== "object") return "params 缺失";
  if (typeof params.size !== "string") return "params.size 缺失";
  if (!Array.isArray(params.variations) || params.variations.length < 3 || params.variations.length > 6) {
    return "params.variations 必须为 3–6 条";
  }
  if (params.variations.some((v) => typeof v !== "string" || !v)) return "params.variations 含空值";
  return null;
}

function readSkills(): StyleSkill[] {
  if (!fs.existsSync(SKILLS_DIR)) {
    console.warn(`[skills] 目录不存在：${SKILLS_DIR}`);
    return [];
  }

  const dirs = fs
    .readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => d.name);

  const loaded: StyleSkill[] = [];

  for (const dirName of dirs) {
    const dir = path.join(SKILLS_DIR, dirName);
    const jsonPath = path.join(dir, "skill.json");
    if (!fs.existsSync(jsonPath)) continue;

    try {
      const raw = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as RawSkill;
      const err = validate(raw, dirName);
      if (err) {
        console.warn(`[skills] skip "${dirName}": ${err}`);
        continue;
      }

      const promptPath = path.join(dir, String(raw.promptFile || "prompt.md"));
      if (!fs.existsSync(promptPath)) {
        console.warn(`[skills] skip "${dirName}": prompt 文件不存在`);
        continue;
      }
      const promptTemplate = fs.readFileSync(promptPath, "utf-8").trim();
      if (!promptTemplate) {
        console.warn(`[skills] skip "${dirName}": prompt 为空`);
        continue;
      }

      const params = raw.params as Record<string, unknown>;
      loaded.push({
        id: dirName,
        name: raw.name as string,
        subtitle: raw.subtitle as string,
        tags: raw.tags as string[],
        cover: raw.cover as string,
        enabled: raw.enabled as boolean,
        order: raw.order as number,
        aspectRatios: raw.aspectRatios as AspectRatio[],
        estimatedSeconds: raw.estimatedSeconds as number,
        promptFile: String(raw.promptFile || "prompt.md"),
        params: {
          size: String(params.size),
          guidance: params.guidance ? String(params.guidance) : undefined,
          variations: params.variations as string[],
          negative: params.negative ? String(params.negative) : undefined,
        },
        promptTemplate,
      });
    } catch (e) {
      console.warn(`[skills] skip "${dirName}": ${(e as Error).message}`);
    }
  }

  return loaded.sort((a, b) => a.order - b.order);
}

export function loadSkills(force = false): StyleSkill[] {
  if (!force && globalForSkills.__portraitSkills) return globalForSkills.__portraitSkills;
  const skills = readSkills();
  globalForSkills.__portraitSkills = skills;
  console.log(`[skills] loaded ${skills.length} style(s): ${skills.map((s) => s.id).join(", ")}`);
  return skills;
}

export function getSkill(id: string): StyleSkill | null {
  return loadSkills().find((s) => s.id === id) ?? null;
}

export function toSummary(skill: StyleSkill): StyleSummary {
  return {
    id: skill.id,
    name: skill.name,
    subtitle: skill.subtitle,
    tags: skill.tags,
    cover: skill.cover,
    aspectRatios: skill.aspectRatios,
    estimatedSeconds: skill.estimatedSeconds,
    order: skill.order,
    size: skill.params.size,
  };
}

export interface CompileOptions {
  variation: string;
  aspectRatio: AspectRatio;
  identityStrength: IdentityStrength;
  keepHairColor: boolean;
  keepGlasses: boolean;
}

export function compilePrompt(skill: StyleSkill, opts: CompileOptions): string {
  let prompt = skill.promptTemplate
    .replaceAll("{{identity}}", IDENTITY_TEXT[opts.identityStrength])
    .replaceAll("{{variation}}", opts.variation)
    .replaceAll("{{aspect}}", ASPECT_TEXT[opts.aspectRatio])
    .replaceAll("{{keepHair}}", opts.keepHairColor ? "保留参考图的发色与发长" : "可以调整发色与发型")
    .replaceAll("{{keepGlasses}}", opts.keepGlasses ? "保留参考图的眼镜" : "可以去掉参考图的眼镜");

  if (skill.params.negative) {
    prompt += `\n\n避免出现：${skill.params.negative}。`;
  }

  if (prompt.length > 320) {
    console.warn(`[skills] "${skill.id}" prompt ${prompt.length} 字，超过建议长度 300`);
  }
  return prompt;
}

export function getVariation(skill: StyleSkill, index: number): string {
  const list = skill.params.variations;
  return list[index % list.length];
}
