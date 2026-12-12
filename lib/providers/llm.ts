import { UpstreamError } from "./types";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ChatResponse {
  model?: string;
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string;
  }>;
  error?: { code?: string; message?: string };
}

const DEFAULT_BASE_URL = "https://token.yuanxuai.xyz/v1";
const DEFAULT_MODEL = "glm-5.3-flash";

function apiKey(): string {
  return (process.env.LLM_API_KEY || "").trim();
}

function baseUrl(): string {
  return (process.env.LLM_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function llmModel(): string {
  return process.env.LLM_MODEL?.trim() || DEFAULT_MODEL;
}

export function llmConfigured(): boolean {
  return Boolean(apiKey());
}

export async function llmChat(
  messages: ChatMessage[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<{ content: string; model: string }> {
  const key = apiKey();
  if (!key) throw new UpstreamError("LLM_API_KEY 未配置", "NO_API_KEY", 503);

  const { temperature = 0.4, maxTokens = 800, timeoutMs = 60_000 } = opts;
  const model = llmModel();
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${baseUrl()}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const text = await res.text();
      let json: ChatResponse = {};
      try {
        json = JSON.parse(text) as ChatResponse;
      } catch {
        /* 非 JSON */
      }

      if (!res.ok) {
        const msg = json?.error?.message || text.slice(0, 200) || `HTTP ${res.status}`;
        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt === 1) {
          throw new UpstreamError(msg, json?.error?.code || "LLM_FAILED", res.status);
        }
        lastErr = new UpstreamError(msg, "LLM_RETRY", res.status);
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }

      const choice = json?.choices?.[0];
      const content = choice?.message?.content?.trim() || "";
      if (!content) {
        throw new UpstreamError(
          `模型没有返回文本（finish_reason=${choice?.finish_reason || "unknown"}）`,
          "LLM_EMPTY",
          502,
        );
      }

      return { content, model: json?.model || model };
    } catch (e) {
      if (e instanceof UpstreamError && e.code !== "LLM_RETRY") throw e;
      lastErr = e;
      if (attempt === 1) break;
    }
  }

  throw lastErr instanceof UpstreamError
    ? lastErr
    : new UpstreamError((lastErr as Error)?.message || "LLM 调用失败", "LLM_FAILED", 502);
}
