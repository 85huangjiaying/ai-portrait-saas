import { llmChat, llmConfigured, llmModel } from "../providers/llm";

export interface VariationPlan {
  hints: string[];
  planned: boolean;
  model: string | null;
}

const DEFAULT_HINTS = [
    "标准半身肖像，人物居中，肩线平齐，画面上缘留少量头顶空间",
    "身体轻微侧转约 15°，头部仍正对镜头，构图略偏近景",
    "近景胸像，肩部放松，表情比上一张更自然一点",
    "七分身，双手自然下垂，背景保留更多负空间",
    "近景，视线轻微偏离镜头，像被抓拍的瞬间",
  ];

function fallback(count: number): string[] {
  return Array.from({ length: count }, (_, i) => DEFAULT_HINTS[i % DEFAULT_HINTS.length]);
}

/**
 * 单张生成接口用的内置构图提示：不调用 LLM，
 * 避免无服务器环境下每张图都重复规划一次。
 */
export function defaultHint(index: number): string {
  const i = Number.isFinite(index) ? Math.abs(Math.floor(index)) : 0;
  return DEFAULT_HINTS[i % DEFAULT_HINTS.length];
}

function parseHints(content: string, count: number): string[] | null {
  const start = content.indexOf("[");
  const end = content.lastIndexOf("]");
  if (start < 0 || end <= start) return null;

  try {
    const arr = JSON.parse(content.slice(start, end + 1)) as unknown;
    if (!Array.isArray(arr)) return null;
    const hints = arr
      .filter((x): x is string => typeof x === "string")
      .map((x) => x.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .map((x) => x.slice(0, 120));
    if (hints.length === 0) return null;
    return Array.from({ length: count }, (_, i) => hints[i % hints.length]);
  } catch {
    return null;
  }
}

/**
 * 用 LLM 为同一套职业照风格规划 N 个克制的构图变化。
 * 只允许改构图 / 机位 / 表情微差；身份、着装、背景、光线必须保持一致。
 * LLM 不可用时自动回落到内置方案，不阻塞主流程。
 */
export async function planHeadshotVariations(input: {
  styleName: string;
  styleDescription: string;
  beautify: string;
  notes?: string;
  count: number;
}): Promise<VariationPlan> {
  if (!llmConfigured()) {
    return { hints: fallback(input.count), planned: false, model: null };
  }

  const system = [
    "你是商业人像摄影指导，正在为同一套职业照风格规划一组连续拍摄的构图变化。",
    "只输出一个 JSON 字符串数组，不要 markdown，不要解释。",
    "每个元素是一句中文构图指令，40 字以内。",
    "硬约束：人物身份、脸型五官、发型、着装、背景颜色、光线方向、美颜程度全部不能变；",
    "只允许调整景别（半身/胸像/近景）、机位高低、身体轻微侧转、头部角度、视线与表情微差。",
    "如果风格本身是证件照或要求正面，必须保持正面，只做景别和表情的极小变化。",
  ].join("\n");

  const user = [
    `风格：${input.styleName}`,
    `风格说明：${input.styleDescription}`,
    `美颜档位：${input.beautify}`,
    input.notes ? `用户额外要求：${input.notes}` : "用户没有额外要求",
    `请给出 ${input.count} 个构图变化，输出 JSON 数组。`,
  ].join("\n");

  try {
    const { content, model } = await llmChat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      { temperature: 0.35, maxTokens: 700, timeoutMs: 45_000 },
    );

    const hints = parseHints(content, input.count);
    if (!hints) {
      console.warn("[llm] 构图规划返回格式不合法，使用内置方案");
      return { hints: fallback(input.count), planned: false, model };
    }
    return { hints, planned: true, model };
  } catch (e) {
    console.warn(`[llm] 构图规划失败，使用内置方案：${(e as Error).message}`);
    return { hints: fallback(input.count), planned: false, model: llmModel() };
  }
}
