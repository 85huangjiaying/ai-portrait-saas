import { UpstreamError, type GenerateArgs, type GenerateOutput } from "./types";

const BASE_URL = process.env.ARK_BASE_URL || "https://ark.cn-beijing.volces.com/api/v3";

interface ArkImageResponse {
  data?: Array<{ url?: string; b64_json?: string; size?: string }>;
  error?: { code?: string; message?: string };
}

export function primaryModel(): string {
  return process.env.ARK_MODEL_PRIMARY || "doubao-seedream-5-5-261028";
}

export function refineModel(): string | null {
  return process.env.ARK_MODEL_REFINE?.trim() || null;
}

export function arkConfigured(): boolean {
  return Boolean(process.env.ARK_API_KEY?.trim());
}

export async function arkGenerate(args: GenerateArgs, modelOverride?: string): Promise<GenerateOutput> {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) throw new UpstreamError("ARK_API_KEY 未配置", "NO_API_KEY", 503);

  const model = modelOverride || primaryModel();

  const body = {
    model,
    prompt: args.prompt,
    image: [args.imageDataUrl],
    size: args.size || "2K",
    response_format: "url",
    output_format: "jpeg",
    watermark: false,
  };

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}/images/generations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      });

      const text = await res.text();
      let json: ArkImageResponse = {};
      try {
        json = JSON.parse(text) as ArkImageResponse;
      } catch {
        /* 非 JSON 响应 */
      }

      if (!res.ok) {
        const msg = json?.error?.message || text.slice(0, 200) || `HTTP ${res.status}`;
        // 4xx 不重试
        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt === 1) {
          throw new UpstreamError(msg, json?.error?.code || "UPSTREAM_FAILED", res.status);
        }
        lastErr = new UpstreamError(msg, "UPSTREAM_RETRY", res.status);
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }

      const item = json?.data?.[0];
      if (item?.url) return { url: item.url, model };
      if (item?.b64_json) return { url: `data:image/jpeg;base64,${item.b64_json}`, model };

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
