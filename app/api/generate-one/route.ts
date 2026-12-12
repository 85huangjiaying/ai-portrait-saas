import { NextResponse, type NextRequest } from "next/server";
import { compilePrompt, getSkill, getVariation } from "@/lib/skills";
import { generateOne, providerName, UpstreamError } from "@/lib/providers";
import { inlineResultImage } from "@/lib/result-image";
import { assertGeneration } from "@/lib/accounts";
import { requireUser } from "@/lib/http";
import type { AspectRatio, IdentityStrength } from "@/lib/types";

/* ============================================================
   单张生成接口（无服务器友好版）
   原架构：建任务 → 后台队列并行生成 4 张 → 落盘 → 前端轮询。
   Vercel 等无服务器环境会杀掉后台任务、内存状态与本地落盘，
   因此改为前端并行发 4 次单张请求，每次请求内同步生成一张，
   直接返回上游图片 URL，不做本地持久化。
   ============================================================ */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|heic|heif);base64,/i;

const ASPECT_DIMS: Record<AspectRatio, { width: number; height: number }> = {
  "3:4": { width: 1776, height: 2368 },
  "1:1": { width: 2048, height: 2048 },
  "9:16": { width: 1440, height: 2560 },
};

/** 相似度占位估算（与原队列一致：真实版本应接人脸 embedding 比对） */
function estimateLikeness(index: number): number {
  const base = [92, 90, 88, 86];
  return base[index % base.length];
}

function unitImageCost(): number {
  const configured = Number(process.env.IMAGE_COST_CNY);
  if (Number.isFinite(configured) && configured > 0) return configured;
  // 网关按 token 计费，未配置单价时不要伪造成本
  return providerName() === "gateway" ? 0 : 0.13;
}

type Bucket = { count: number; resetAt: number };
const globalForRate = globalThis as unknown as { __portraitOneRate?: Map<string, Bucket> };

function rateLimit(ip: string): boolean {
  if (!globalForRate.__portraitOneRate) globalForRate.__portraitOneRate = new Map();
  const map = globalForRate.__portraitOneRate;
  const now = Date.now();
  const bucket = map.get(ip);

  // 单张接口一次套图发 4 个请求，限流额度相应放宽
  if (!bucket || now > bucket.resetAt) {
    map.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= 60) return false;
  bucket.count += 1;
  return true;
}

function fail(status: number, code: string, message: string, retryable = false) {
  return NextResponse.json(
    { ok: false, error: { code, message, retryable }, requestId: `req_${Date.now()}` },
    { status },
  );
}

export async function POST(request: NextRequest) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "local";

  if (!rateLimit(ip)) {
    return fail(429, "RATE_LIMITED", "操作太频繁了，等一分钟再试", true);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail(400, "INVALID_PAYLOAD", "请求体不是合法 JSON");
  }

  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  if (!(await assertGeneration(auth.user.id, body.generationId))) {
    return fail(402, "NO_CREDITS", "额度不足或生成登记已过期，请重新开始");
  }
  const styleId = typeof body.styleId === "string" ? body.styleId : "";
  const image = typeof body.image === "string" ? body.image : "";
  const aspectRatio = (body.aspectRatio as AspectRatio) || "3:4";
  const identityStrength = (body.identityStrength as IdentityStrength) || "standard";
  const indexRaw = Number(body.index ?? 0);
  const index = Number.isFinite(indexRaw) ? Math.min(3, Math.max(0, Math.floor(indexRaw))) : 0;

  if (!styleId) return fail(400, "INVALID_PAYLOAD", "缺少 styleId");
  const skill = getSkill(styleId);
  if (!skill) return fail(404, "STYLE_NOT_FOUND", "这个风格不存在或已下架");
  if (!["3:4", "1:1", "9:16"].includes(aspectRatio)) {
    return fail(400, "INVALID_PAYLOAD", "aspectRatio 只能是 3:4 / 1:1 / 9:16");
  }
  if (!["natural", "standard", "strict"].includes(identityStrength)) {
    return fail(400, "INVALID_PAYLOAD", "identityStrength 取值非法");
  }
  if (!image) return fail(400, "INVALID_PAYLOAD", "缺少图片");
  if (!DATA_URL_RE.test(image)) {
    return fail(400, "UNSUPPORTED_FORMAT", "支持 JPG / PNG / WEBP，换一张试试");
  }
  if (body.consent !== true) {
    return fail(400, "CONSENT_REQUIRED", "请先确认照片授权");
  }

  const base64 = image.slice(image.indexOf(",") + 1);
  const bytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  if (bytes > MAX_IMAGE_BYTES) {
    return fail(400, "IMAGE_TOO_LARGE", "图片超过 10MB，建议压缩后上传");
  }
  if (bytes < 30 * 1024) {
    return fail(400, "IMAGE_TOO_SMALL", "图片太小了，建议上传分辨率更高的照片");
  }

  const prompt = compilePrompt(skill, {
    variation: getVariation(skill, index),
    aspectRatio,
    identityStrength,
    keepHairColor: body.keepHairColor !== false,
    keepGlasses: body.keepGlasses !== false,
  });

  try {
    const out = await generateOne({
      prompt,
      imageDataUrl: image,
      size: skill.params.size,
      aspectRatio,
      styleId: skill.id,
      index,
    });

    const dims = ASPECT_DIMS[aspectRatio];
    // 服务端中转成 data URL，避免前端直连上游图片域名失败/过期
    const url = await inlineResultImage(out.url);
    return NextResponse.json({
      ok: true,
      data: {
        index,
        url,
        width: dims.width,
        height: dims.height,
        likeness: estimateLikeness(index),
        likenessEstimated: true,
        best: false,
        model: out.model,
        provider: providerName(),
        unitCostCny: unitImageCost(),
      },
    });
  } catch (e) {
    const err = e as UpstreamError;
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return fail(
      status,
      err.code || "UPSTREAM_FAILED",
      err.message || "本次生成没有成功，请换个风格或照片再试",
      status === 429 || status >= 500,
    );
  }
}
