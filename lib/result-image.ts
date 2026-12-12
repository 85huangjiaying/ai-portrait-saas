import sharp from "sharp";

/**
 * 把上游生成的图片在服务端下载下来，转成 data URL 返回前端。
 *
 * 为什么不直接返回上游 URL：
 * 1. 上游图片托管在火山 TOS（*.volces.com），部分用户网络/代理下
 *    直接加载会 ERR_CONNECTION_CLOSED，生成成功了图却显示不出来。
 * 2. 上游签名 URL 24 小时后失效，历史记录里的图会裂。
 * 服务端中转后前端只跟本站域名打交道，两个问题一起解决。
 *
 * 下载或转码失败时回退到原始 URL，至少不比原来差。
 */
export async function inlineResultImage(
  url: string,
  opts: { mirror?: boolean } = {},
): Promise<string> {
  if (!/^https?:\/\//i.test(url)) return url;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return url;
    const buf = Buffer.from(await res.arrayBuffer());
    let pipeline = sharp(buf);
    // 水平翻转修复生图模型镜像人脸（flop 是水平，flip 是垂直）
    if (opts.mirror) pipeline = pipeline.flop();
    const out = await pipeline.jpeg({ quality: 90 }).toBuffer();
    return `data:image/jpeg;base64,${out.toString("base64")}`;
  } catch (e) {
    console.warn(`[result-image] inline skipped: ${(e as Error).message}`);
    return url;
  }
}
