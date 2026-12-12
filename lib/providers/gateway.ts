import { UpstreamError, type GenerateArgs, type GenerateOutput } from "./types";

/**
 * 通用 OpenAI 兼容生图网关。
 * 走 /images/edits（multipart）而不是 /images/generations：
 * 我们的业务永远是「一张参考图 + 风格提示词」的图生图，edits 才能吃到 reference。
 */

const DEFAULT_BASE_URL = "https://token.yuanxuai.xyz/v1";
const DEFAULT_MODEL = "gpt-image-2.5";

interface GatewayImageResponse {
  data?: Array<{ url?: string; b64_json?: string; width?: number; height?: number }>;
  error?: { code?: string; message?: string; type?: string };
}

const ASPECT_SIZE: Record<string, string> = {
  "3:4": "1368x1824",
  "4:5": "1440x1800",
  "9:16": "1080x1920",
  "1:1": "1536x1536",
  "4:3": "1824x1368",
  "16:9": "1920x1080",
};

function apiKey(): string {
  return (process.env.IMAGE_API_KEY || "").trim();
}

function baseUrl(): string {
  return (process.env.IMAGE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function gatewayModel(): string {
  return process.env.IMAGE_MODEL?.trim() || DEFAULT_MODEL;
}

export function gatewayConfigured(): boolean {
  return Boolean(apiKey());
}

function resolveSize(args: GenerateArgs): string {
  const raw = args.size?.trim();
  if (raw && /^\d{3,5}x\d{3,5}$/i.test(raw)) return raw.toLowerCase();
  return ASPECT_SIZE[args.aspectRatio || "3:4"] || ASPECT_SIZE["3:4"];
}

function sniffMime(base64: string): { mime: string; ext: string } {
  if (base64.startsWith("/9j/")) return { mime: "image/jpeg", ext: "jpg" };
  if (base64.startsWith("iVBOR")) return { mime: "image/png", ext: "png" };
  if (base64.startsWith("UklGR")) return { mime: "image/webp", ext: "webp" };
  return { mime: "image/png", ext: "png" };
}

async function referenceBlob(image: string): Promise<{ blob: Blob; filename: string }> {
  if (image.startsWith("data:image/")) {
    const comma = image.indexOf(",");
    const header = image.slice(5, comma);
    const mime = header.split(";")[0] || "image/jpeg";
    const base64 = image.slice(comma + 1);
    const buf = Buffer.from(base64, "base64");
    if (!buf.byteLength) throw new UpstreamError("参考图为空", "INVALID_IMAGE", 400);
    return {
      blob: new Blob([new Uint8Array(buf)], { type: mime }),
      filename: mime.includes("png") ? "reference.png" : "reference.jpg",
    };
  }

  if (/^https:\/\//i.test(image)) {
    const res = await fetch(image, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new UpstreamError(`下载参考图失败：HTTP ${res.status}`, "REFERENCE_FETCH_FAILED", 502);
    const type = res.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.byteLength) throw new UpstreamError("参考图为空", "INVALID_IMAGE", 400);
    return {
      blob: new Blob([new Uint8Array(buf)], { type }),
      filename: type.includes("png") ? "reference.png" : "reference.jpg",
    };
  }

  throw new UpstreamError("参考图必须是 dataURL 或 https 地址", "INVALID_IMAGE", 400);
}

export async function gatewayGenerate(
  args: GenerateArgs,
  modelOverride?: string,
): Promise<GenerateOutput> {
  const key = apiKey();
  if (!key) throw new UpstreamError("IMAGE_API_KEY 未配置", "NO_API_KEY", 503);

  const model = modelOverride || gatewayModel();
  const size = resolveSize(args);
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { blob, filename } = await referenceBlob(args.imageDataUrl);

      const form = new FormData();
      form.set("model", model);
      form.set("prompt", args.prompt);
      form.set("image", blob, filename);
      form.set("size", size);
      form.set("n", "1");

      const res = await fetch(`${baseUrl()}/images/edits`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(300_000),
      });

      const text = await res.text();
      let json: GatewayImageResponse = {};
      try {
        json = JSON.parse(text) as GatewayImageResponse;
      } catch {
        /* 非 JSON */
      }

      if (!res.ok) {
        const msg = json?.error?.message || text.slice(0, 200) || `HTTP ${res.status}`;
        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt === 1) {
          throw new UpstreamError(msg, json?.error?.code || "UPSTREAM_FAILED", res.status);
        }
        lastErr = new UpstreamError(msg, "UPSTREAM_RETRY", res.status);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }

      const item = json?.data?.[0];
      if (item?.url) return { url: item.url, model };
      if (item?.b64_json) {
        const { mime } = sniffMime(item.b64_json);
        return { url: `data:${mime};base64,${item.b64_json}`, model };
      }

      throw new UpstreamError("上游未返回图片", "EMPTY_RESULT", 502);
    } catch (e) {
      if (e instanceof UpstreamError && e.code !== "UPSTREAM_RETRY") throw e;
      lastErr = e;
      if (attempt === 1) break;
    }
  }

  throw lastErr instanceof UpstreamError
    ? lastErr
    : new UpstreamError((lastErr as Error)?.message || "上游调用失败", "UPSTREAM_FAILED", 502);
}
