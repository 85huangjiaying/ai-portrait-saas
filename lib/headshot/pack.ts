import fs from "node:fs";
import path from "node:path";

/* ============================================================
   exec-headshot Skill 接入层
   源仓库：https://github.com/Vivixiao980/exec-headshot-skill
   本文件只做三件事：读 styles/*.json、校验、按原 Skill 规则拼 prompt
   ============================================================ */

export type HeadshotAspect = "3:4" | "4:5" | "9:16" | "1:1" | "4:3" | "16:9";
export type BeautifyLevel = "off" | "light" | "medium";

export interface HeadshotStyle {
  id: string;
  name: string;
  description: string;
  tags: string[];
  prompt: string;
  cover: string;
  order: number;
}

export interface HeadshotStyleSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  cover: string;
  aspectRatios: HeadshotAspect[];
  estimatedSeconds: number;
}

function resolvePackDir(): string {
  const candidates = [
    process.env.EXEC_HEADSHOT_DIR,
    path.join(process.cwd(), "skills", "exec-headshot"),
    path.join(process.cwd(), "..", "skills", "exec-headshot"),
  ].filter(Boolean) as string[];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "styles"))) return dir;
  }
  return candidates[0];
}

export const HEADSHOT_PACK_DIR = resolvePackDir();

export const HEADSHOT_ASPECTS: HeadshotAspect[] = ["3:4", "4:5", "9:16", "1:1", "4:3", "16:9"];

/** 火山方舟 Seedream 5.5 的尺寸落点：控制在 2.6MP 以内，全部是 8 的倍数 */
export const ASPECT_SIZE: Record<HeadshotAspect, string> = {
  "3:4": "1368x1824",
  "4:5": "1440x1800",
  "9:16": "1080x1920",
  "1:1": "1536x1536",
  "4:3": "1824x1368",
  "16:9": "1920x1080",
};

export const ASPECT_HINT: Record<HeadshotAspect, string> = {
  "3:4": "3:4 竖构图，标准证件照 / 简历 / 官网团队页比例",
  "4:5": "4:5 竖构图，适合小红书与个人主页",
  "9:16": "9:16 竖构图，适合手机全屏与视频封面",
  "1:1": "1:1 方形构图，适合微信 / 飞书 / LinkedIn 头像",
  "4:3": "4:3 横构图，适合横版人像与网页 banner",
  "16:9": "16:9 横构图，人物居中，两侧留背景空间，适合演讲海报与 PPT",
};

export const BEAUTIFY_LABEL: Record<BeautifyLevel, string> = {
  off: "纯还原",
  light: "轻美颜（海马体精修级）",
  medium: "精致美颜（写真精修级）",
};

/* ---------- 全局规则：原 Skill generate.mjs 的 GLOBAL_RULES ---------- */
const GLOBAL_RULES = `\n\n【人物身份核对 —— 全局最高优先级，凌驾于风格要求之上】
- 先观察输入照片：这个人的脸是长是圆、下颌线和下巴的形状、面部的长宽比例——生成时必须原样保持，禁止把长脸画圆、把脸缩短、把下巴磨圆
- 以输入照片为唯一基准，1:1 复刻这个人的身份特征：脸型轮廓、五官形状与间距、单双眼皮、卧蚕、鼻型、唇形、下颌线、肤色、发际线、发色，全部与输入照片一致
- 输入照片中的标志性细节必须保留：痣、雀斑、酒窝、卧蚕、牙齿形态、眼镜（如有）等，一个都不要"修掉"
- 结构层只允许「轻微」美化（见美颜档位），禁止「大幅」改动：不大幅瘦脸、不把脸削成尖锥、不缩短脸型、不夸张放大眼睛、不垫高鼻梁、不改变唇形和五官间距——骨相和辨识度必须保持是同一个人
- 年龄感与原照片严格一致：职业装和正式光线容易让人「显老十岁」，必须避免——不增加皱纹和成熟感、不老化气质；同时也不刻意减龄
- 质感层允许「专业摄影师级精修」：把肤色修成干净通透的冷白或暖白（按本人肤底走，绝不发灰发黄发暗）、提亮气色、淡化黑眼圈/痘印/油光、柔肤磨皮、顺滑碎发、牙齿轻微提白。目标是「状态最好的本人」
- 磨皮天花板：皮肤细腻光滑即可，但仍要是「真实人的皮肤」，不要纯塑料瓷面、不要失去全部立体感和光影
- 头发必须有真实细节：发丝根根分明、边缘有自然碎发和飞絮，禁止头盔状的整块头发
- 完成后自检一次：这张脸放在输入照片旁边，是否会被认成同一个人？不是则重做

IDENTITY LOCK (critical, overrides style): this is the SAME REAL PERSON as in the input photo. Facial STRUCTURE must stay identical: same face shape and length-to-width ratio, same jawline and chin, same eye size and shape (no enlargement), nose, lips and hairline. Light professional retouching IS allowed — even out skin tone, brighten complexion, remove temporary blemishes, skin smoothing for a refined polished finish (still real skin, not plastic). A close friend must instantly recognize them.

【姿态与眼神矫正 —— 输入照片角度刁钻时必须执行】
- 眼神是证件照的硬性要求：双眼瞳孔正对镜头中心、与观看者对视，眼神聚焦有神。无论输入照片眼睛看向哪里，成片必须矫正为直视镜头
- 面部朝向：完全正面，或最多向镜头右侧微偏 10–15 度的近正脸；输入是侧脸/大角度时必须转正到这个范围
- 无论输入照片中人物是低头、抬头、侧脸、说话中张嘴、闭眼还是大笑，都必须矫正为标准职业照姿态：头部端正、双肩放平、双眼自然睁开
- 表情统一调整为该风格要求的表情（默认自然微笑）；说话中的张嘴、瞬间抓拍的夸张表情不得带入成片
- 手、手势、手臂动作不入镜（除非风格明确要求）
- 如果输入照片是镜像画面（如自拍视频帧，背景文字反向），按真实方向还原人物
- 关键：矫正的是姿态和眼神，不是长相——转正角度后的五官、脸型、发型仍必须严格符合输入照片中这个人的身份特征

【构图与头身比例 —— 重点修正：输入多为大头照，必须缩小头部重新构图】
- 用户上传的几乎都是正脸大头自拍/特写，头部占满画面。生成时必须「重新构图、把镜头明显拉远」，缩小头部在画面里的占比，腾出空间展示肩膀和上半身胸口
- 目标是标准证件/职业胸像：头部（含头发）高度只占画面高度的约 25%–32%（宁可更小，不要更大），头顶留出明显呼吸空间，画面下边缘截到上胸/胸口而不是脖子或下巴，人物左右两侧也留出背景空间
- 头身比例符合真实人体解剖：肩宽明显大于头宽（约 2 倍以上），脖子和肩膀自然衔接，绝不能头大身小、头顶满框、肩膀被裁掉
- 镜头感像 85mm 中距离拍摄，纠正掉手机前置/贴脸自拍那种「近距大头广角透视」

【画面规则】
- 真实摄影照片质感，不是插画或 3D 渲染
- 画面中只有这一个人，不出现其他人
- 移除原照片中的临时物品：头戴麦克风、话筒、工牌、耳机、手机等，不带入新照片
- 不添加任何文字、水印、logo、边框、装饰图形`;

/* ---------- 美颜档位：原 Skill 的三档文案 ---------- */
const BEAUTIFY_BLOCKS: Record<BeautifyLevel, string> = {
  off: "\n\n【美颜档位：off】纯还原，不做任何美化；保留皮肤真实纹理、面部自然特征与年龄感。",
  light: `\n\n【轻美颜 —— 海马体精修师标准，自然不假】
在严格保持本人辨识度（仍一眼认得是同一个人）的前提下，做专业证件照精修师的标准轻美颜：
- 小脸：下颌线和脸颊轮廓「轻微」收窄柔化，显脸小一点点，但保持原脸型走向、左右对称、透视正确（绝不削成尖锥脸、不缩短脸、不大小脸）
- 淡妆：自然裸妆感——眉形顺、睫毛根根分明、一点点自然腮红提气色、唇色饱满均匀（裸粉或豆沙色）、卧蚕自然、眼神有光无红血丝；妆感清透不浓艳
- 头发：发量增多更蓬松——颅顶微增高、填补发缝空隙、统一发色有光泽；重点处理毛躁——把炸开的碎发、飞絮、断发、毛刺顺滑收拢，发丝服帖柔顺有光泽，但仍保留真实发丝质感不结成一块
- 皮肤：先判断本人肤底是冷调还是暖调，修成对应的「干净冷白」或「干净暖白」——绝不能是发灰、发黄、发暗的脏肤色；提亮气色去暗沉、淡化黑眼圈和瑕疵；做自然柔肤磨皮，保留一点点真实皮肤质感，不要塑料假面；牙齿轻微提白
- 总原则：呈现「本人状态最好 + 刚做完头发化好淡妆 + 专业精修」的样子。轻微即可，绝不过度。`,
  medium: `\n\n【精致美颜 —— 精修写真级，明显变美但仍是本人】
在保持本人核心辨识度（熟人仍认得出）的前提下，做更精致的写真级美颜：
- 小脸：下颌和脸颊适度收窄、轮廓更流畅立体，明显显脸小，但保持原脸型基本走向和左右对称、透视正确（不削尖锥、不缩短脸）
- 精致妆容：完整裸妆——立体眉、分明睫毛、自然眼线、提气色腮红、饱满均匀唇色、卧蚕高光、明亮有神的眼睛；妆感精致但不浓艳
- 头发：颅顶增高更蓬松饱满、发缝填补、发色统一有光泽；炸开的碎发、飞絮、毛刺全部顺滑收拢，发丝服帖柔顺有高级光泽（像专业造型护理过），仍保留真实发丝质感
- 皮肤：先判断本人肤底冷暖，修成对应的「干净冷白」或「干净暖白」通透肤色——绝不发灰发黄发暗；提亮去暗沉、淡化黑眼圈瑕疵；磨皮细腻光滑有高级感（仍是真实人皮肤质感不是塑料假面）；牙齿美白
- 五官：眼睛可「极轻微」提亮放大、鼻梁可「极轻微」提亮显立体——幅度极小，绝不改变五官比例和辨识度
- 总原则：像专业写真馆精修成片，明显比生活照好看，但放在本人旁边一眼认得出是同一个人。`,
};

interface RawStyle {
  name?: unknown;
  description?: unknown;
  tags?: unknown;
  prompt?: unknown;
}

const cacheHolder = globalThis as unknown as { __headshotStyles?: HeadshotStyle[] };

function readStyles(): HeadshotStyle[] {
  const dir = path.join(HEADSHOT_PACK_DIR, "styles");
  if (!fs.existsSync(dir)) {
    console.warn(`[headshot] 风格目录不存在：${dir}`);
    return [];
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  const list: HeadshotStyle[] = [];

  for (const file of files) {
    const id = file.replace(/\.json$/, "");
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf-8")) as RawStyle;
      if (typeof raw.name !== "string" || !raw.name.trim()) throw new Error("name 缺失");
      if (typeof raw.prompt !== "string" || raw.prompt.trim().length < 40) throw new Error("prompt 过短或缺失");
      const tags = Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === "string") : [];
      list.push({
        id,
        name: raw.name.trim(),
        description: typeof raw.description === "string" ? raw.description.trim() : "",
        tags,
        prompt: raw.prompt.trim(),
        cover: `/headshots/${id}.jpg`,
        order: list.length + 1,
      });
    } catch (e) {
      console.warn(`[headshot] skip "${file}": ${(e as Error).message}`);
    }
  }

  return list;
}

export function loadHeadshotStyles(force = false): HeadshotStyle[] {
  if (!force && cacheHolder.__headshotStyles) return cacheHolder.__headshotStyles;
  const styles = readStyles();
  cacheHolder.__headshotStyles = styles;
  console.log(`[headshot] loaded ${styles.length} style(s) from exec-headshot`);
  return styles;
}

export function getHeadshotStyle(id: string): HeadshotStyle | null {
  return loadHeadshotStyles().find((s) => s.id === id) ?? null;
}

export function toHeadshotSummary(style: HeadshotStyle): HeadshotStyleSummary {
  return {
    id: style.id,
    name: style.name,
    description: style.description,
    tags: style.tags,
    cover: style.cover,
    aspectRatios: HEADSHOT_ASPECTS,
    estimatedSeconds: 46,
  };
}

export interface BuildPromptOptions {
  aspectRatio: HeadshotAspect;
  beautify: BeautifyLevel;
  notes?: string;
}

/** 拼 prompt：风格 → 全局规则 → 美颜档位 → 用户额外要求 → 输出规格 */
export function buildHeadshotPrompt(style: HeadshotStyle, opts: BuildPromptOptions): string {
  const notes = (opts.notes || "").trim().slice(0, 300);
  const parts = [
    style.prompt,
    GLOBAL_RULES,
    BEAUTIFY_BLOCKS[opts.beautify],
    notes ? `\n\n【用户额外要求 —— 优先满足】\n${notes}` : "",
    `\n\n【输出规格】${ASPECT_HINT[opts.aspectRatio]}；真实摄影质感，人物为画面唯一主体。`,
  ];
  return parts.filter(Boolean).join("");
}
