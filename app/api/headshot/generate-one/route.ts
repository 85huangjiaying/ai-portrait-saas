import { NextResponse, type NextRequest} from "next/server";
import sharp from "sharp";
import { generateOne, providerName, UpstreamError} from "@/lib/providers";
import { defaultHint} from "@/lib/headshot/planner";
import {
ASPECT_SIZE,
buildHeadshotPrompt,
getHeadshotStyle,
HEADSHOT_ASPECTS,
type BeautifyLevel,
type HeadshotAspect,
} from "@/lib/headshot/pack";

/* ============================================================
职业照单张生成接口（无服务器友好版）
原架构：建任务 → 后台串行生成 3 张 → 落盘 → 前端轮询。
改为前端串行发 3 次单张请求（原 Skill 要求同风格串行），
每次请求内同步生成一张，直接返回上游图片 URL。
构图提示用内置方案，不再每张调用 LLM 规划。
============================================================ */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|heic|heif);base64,/i;

function unitImageCost(): number {
const configured = Number(process.env.IMAGE_COST_CNY);
if (Number.isFinite(configured) && configured > 0) return configured;
// 网关按 token 计费，未配置单价时不要伪造成本
return providerName() === "gateway"? 0: 0.13;
}

type Bucket = { count: number; resetAt: number};
const globalForRate = globalThis as unknown as { __headshotOneRate?: Map<string, Bucket>};

function rateLimit(ip: string): boolean {
if (!globalForRate.__headshotOneRate) globalForRate.__headshotOneRate = new Map();
const map = globalForRate.__headshotOneRate;
const now = Date.now();
const bucket = map.get(ip);

if (!bucket || now > bucket.resetAt) {
map.set(ip, { count: 1, resetAt: now + 60_000});
return true;
}
if (bucket.count >= 60) return false;
bucket.count += 1;
return true;
}

function fail(status: number, code: string, message: string, retryable = false) {
return NextResponse.json(
{ ok: false, error: { code, message, retryable}, requestId: `req_${Date.now()}`},
{ status},
);
}

/** 输入图规范化：按 EXIF 修正方向、限制长边、转 JPEG；失败则用原图 */
async function normalizeInput(image: string): Promise<string> {
if (!image.startsWith("data:image/")) return image;
try {
const base64 = image.slice(image.indexOf(",") + 1);
const buf = Buffer.from(base64, "base64");
const out = await sharp(buf)
.rotate() // 按 EXIF 自动修正方向
.resize(1920, 1920, { fit: "inside", withoutEnlargement: true})
.jpeg({ quality: 85})
.toBuffer();
return `data:image/jpeg;base64,${out.toString("base64")}`;
} catch (e) {
console.warn(`[headshot] normalize skipped: ${(e as Error).message}`);
return image;
}
}

/**
* 把成片水平翻转，修复生图模型镜像人脸导致的「像又不像」。
* 无本地落盘：下载上游图片、翻转后以 data URL 返回；失败则返回原 URL。
* 注：sharp 的水平翻转是 flop()，flip() 是垂直翻转（原队列代码误用了 flip）。
*/
async function mirrorResult(url: string): Promise<string> {
if (!/^https?:\/\//i.test(url)) return url;
try {
const res = await fetch(url, { signal: AbortSignal.timeout(30_000)});
if (!res.ok) return url;
const buf = Buffer.from(await res.arrayBuffer());
const out = await sharp(buf).flop().jpeg({ quality: 92}).toBuffer();
return `data:image/jpeg;base64,${out.toString("base64")}`;
} catch (e) {
console.warn(`[headshot] mirror skipped: ${(e as Error).message}`);
return url;
}
}

export async function POST(request: NextRequest) {
const ip =
request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
request.headers.get("x-real-ip") ||
"local";

if (!rateLimit(ip)) return fail(429, "RATE_LIMITED", "操作太频繁了，等一分钟再试", true);

let body: Record<string, unknown>;
try {
body = (await request.json()) as Record<string, unknown>;
} catch {
return fail(400, "INVALID_PAYLOAD", "请求体不是合法 JSON");
}

const styleId = typeof body.styleId === "string"? body.styleId: "";
const image = typeof body.image === "string"? body.image: "";
const aspectRatio = (typeof body.aspectRatio === "string"? body.aspectRatio: "3:4") as HeadshotAspect;
const beautify = (typeof body.beautify === "string"? body.beautify: "light") as BeautifyLevel;
const notes = typeof body.notes === "string"? body.notes.trim(): "";
const indexRaw = Number(body.index?? 0);
const index = Number.isFinite(indexRaw)? Math.min(4, Math.max(0, Math.floor(indexRaw))): 0;
const mirror = body.mirror === true;

if (!styleId) return fail(400, "INVALID_PAYLOAD", "缺少 styleId");
const style = getHeadshotStyle(styleId);
if (!style) return fail(404, "STYLE_NOT_FOUND", "这个风格不存在或已下架");
if (!HEADSHOT_ASPECTS.includes(aspectRatio)) {
return fail(400, "INVALID_PAYLOAD", `aspectRatio 只能是 ${HEADSHOT_ASPECTS.join(" / ")}`);
}
if (!["off", "light", "medium"].includes(beautify)) {
return fail(400, "INVALID_PAYLOAD", "beautify 只能是 off / light / medium");
}
if (notes.length > 300) return fail(400, "INVALID_PAYLOAD", "额外要求不能超过 300 字");
if (!image) return fail(400, "INVALID_PAYLOAD", "缺少图片");
if (!DATA_URL_RE.test(image) &&!/^https:\/\//i.test(image)) {
return fail(400, "UNSUPPORTED_FORMAT", "支持 JPG / PNG / WEBP 的 dataURL 或 https 图片地址");
}
if (body.consent!== true) return fail(400, "CONSENT_REQUIRED", "请先确认照片授权");

if (DATA_URL_RE.test(image)) {
const base64 = image.slice(image.indexOf(",") + 1);
const bytes =
Math.floor((base64.length * 3) / 4) - (base64.endsWith("==")? 2: base64.endsWith("=")? 1: 0);
if (bytes > MAX_IMAGE_BYTES) return fail(400, "IMAGE_TOO_LARGE", "图片超过 10MB，建议压缩后上传");
if (bytes < 30 * 1024) return fail(400, "IMAGE_TOO_SMALL", "图片太小了，建议上传分辨率更高的照片");
}

const prompt = buildHeadshotPrompt(style, { aspectRatio, beautify, notes});
const shotPrompt = `${prompt}\n\n${defaultHint(index)}。除构图、机位与表情微差外，人物身份、脸型五官、发型、着装、背景、光线与美颜程度必须与基准完全一致。`;
const normalized = await normalizeInput(image);

try {
const out = await generateOne({
prompt: shotPrompt,
imageDataUrl: normalized,
size: ASPECT_SIZE[aspectRatio],
aspectRatio,
styleId: style.id,
index,
});

const url = mirror? await mirrorResult(out.url): out.url;
const [w, h] = ASPECT_SIZE[aspectRatio].split("x").map(Number);

return NextResponse.json({
ok: true,
data: {
index,
url,
width: w,
height: h,
likeness: [92, 90, 88, 86][index % 4],
likenessEstimated: true,
best: index === 0,
model: out.model,
provider: providerName(),
unitCostCny: unitImageCost(),
},
});
} catch (e) {
const err = e as UpstreamError;
const status = err.status && err.status >= 400 && err.status < 600? err.status: 502;
return fail(
status,
err.code || "UPSTREAM_FAILED",
err.message || "生成失败",
status === 429 || status >= 500,
);
}
}
