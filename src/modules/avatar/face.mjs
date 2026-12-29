export const facePrompt = `严格参照这位角色本人的脸，制作一张给 Live2D 使用的透明 PNG 精细部件贴图，日系二次元赛璐璐风。画布竖版，严格两列三行共六个等大方格。每格正中一个独立部件，格与格透明留白，所有部件四周留至少 10% 透明边距。无背景，无底色，无白边，无文字数字，无格线，无棋盘。不要画人或完整的脸。六格内容严格依次如下：
第一行左格：角色完整的正面前发外壳，包括头顶发丝、发饰、刘海、两侧垂到下巴的鬓发，外轮廓与参考一致，脸部开口内部完全透明，像能套在空白脸上的前发假发片。不能画后脑、长后发、脖子、衣服或皮肤。
第一行右格：仅一只画面左边的睁眼眼白，白色不透明眼白弧面连着精致的上、下睫毛，外眼角在画面左侧，右边是内眼角，神态温柔有神。整只眼睛内部空白，绝对不要瞳孔、虹膜、眉毛、皮肤。
第二行左格：一枚与参考图眼睛同色的完整近圆形虹膜，包含深色瞳孔、多层通透渐变与精致亮点。无眼白无睫毛。
第二行右格：一只画面左边自然闭眼时的完整睫毛，细柔向下弯的深色弧线，外眼角在左侧，稍粗且有几根细翘睫毛。只有睫毛，无眼皮、肤色、眼白或眉毛。
第三行左格：只有一条画面左侧自然舒展的细眉，发色协调，柔和微弧。
第三行右格：只有一枚正面二次元小鼻尖，淡粉色短小阴影与微小高光，不画鼻梁或脸部。
每格部件都单独放大展示，眼睛、眉毛和睫毛各只有单侧一只，不能成对。保持角色原本配色和笔触。`;
export const eyeRepairPrompt =
  "保持这张透明 PNG 六宫格素材表的尺寸和构图，完全保留其余五格，只修改第一排右边的眼睛。保留它的深色上睫毛和下眼线，把这只眼的轮廓内部整个填满不透明的浅灰白色巩膜，中央要有非常明显的实心瓷白色，眼白从左眼角到右眼角完整连续，带一点睫毛下的淡紫灰阴影。无瞳孔、无虹膜，眼睛内部绝对不能有透明洞。外部背景仍真透明，无网格、无文字、无底色。";
export const rearPrompt =
  "根据参考立绘生成同画风的独立后发底片，作为 Live2D 头部后方最底层，正面视角，保留原发色、亮暗纹理和波浪走向。从头部后面直到发尾的一整片连续柔顺长发，整体轮廓接近正方形，头顶窄圆弧，往下渐宽，发尾向两边飘开，保持内侧和中间也有发丝填满，不留人形空洞。只画这一片后发，严禁头饰、蝴蝶结、呆毛、耳朵、翅膀、发髻、帽子、刘海、前发、面部、皮肤和身体。全图仅一个部件，完整居中，四周透明余量，真实透明背景 PNG，无描白无文字。";
export const landmarkPrompt =
  "这是角色面部局部图，按图中网格读数，左上为0,0，右下1000,1000。严格按画面左右，L=画面左。通过工具提交，所有值均为[x,y]整数。键为eyeL,eyeR（瞳孔中心），browL,browR（眉毛中点），nose（鼻尖），mouth（闭口中心），cornerL,cornerR（唇角），cheekL,cheekR（鼻尖高度的左右脸颊边界，不含头发），jawL,jawR（嘴唇高度脸颊外轮廓，不含头发），chin（下巴最低点），outerL,innerL,innerR,outerR（双眼外内眼角），upperL,upperR,lowerL,lowerR（眼睑最高最低点）。不要把脖子当下巴。";
export async function locateFeatures(image, spec, view, inspect) {
  const [x, y] = spec.eyeL,
    dx = spec.eyeR[0] - x,
    h = (dx * 1024) / 1536;
  const box = [
    Math.max(0, x - dx * 1.45),
    Math.max(0, y - h * 1.8),
    Math.min(1, x + dx * 2.45),
    Math.min(1, y + h * 1.8),
  ];
  const {
    image: crop,
    crop: [l, t, r, b],
  } = await view(image, box);
  const raw = await inspect(landmarkPrompt, crop);
  const points = {};
  try {
    const data = raw;
    for (const k of "eyeL eyeR browL browR nose mouth cornerL cornerR cheekL cheekR jawL jawR chin outerL innerL innerR outerR upperL upperR lowerL lowerR".split(
      " ",
    )) {
      const v = data[k];
      if (
        !Array.isArray(v) ||
        v.length !== 2 ||
        v.some((n) => !Number.isFinite(n) || n < 0 || n > 1000)
      )
        throw Error();
      points[k] = [
        Math.round((l + ((r - l) * v[0]) / 1000) * 1024),
        Math.round((t + ((b - t) * v[1]) / 1000) * 1536),
      ];
    }
    const p = points;
    if (
      ![p.outerL, p.eyeL, p.innerL, p.innerR, p.eyeR, p.outerR].every(
        (v, i, list) => !i || v[0] > list[i - 1][0],
      ) ||
      p.chin[1] <= p.mouth[1] ||
      p.nose[1] >= p.mouth[1] ||
      p.nose[1] <= p.eyeL[1] ||
      Math.abs(p.eyeL[0] - x * 1024) > dx * 1024 * 0.25 ||
      Math.abs(p.eyeL[1] - y * 1536) > h * 1536 * 0.25
    )
      throw Error();
  } catch {
    throw Error("视觉定位失败：面部辅助线坐标不完整或顺序异常。");
  }
  return points;
}
