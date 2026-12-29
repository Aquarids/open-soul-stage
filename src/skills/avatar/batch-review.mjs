import { garmentRubric, garmentFormat } from "./garment-review.mjs";
export function groupReviews(client) {
  let queue = [],
    running = false;
  async function flush() {
    if (running || !queue.length) return;
    running = true;
    const group = queue.splice(0, 4);
    try {
      const content = [
        {
          type: "text",
          text:
            garmentRubric +
            '逐套独立检查胸腰、正侧背对照、肩颈、动作、拇指方向和袖口遮挡。按图片编号通过工具提交 {"items":[...]}，每项要有 id 和以下字段：' +
            garmentFormat,
        },
      ];
      group.forEach(({ name, url }, i) =>
        content.push(
          { type: "text", text: "编号 " + (i + 1) + "，目标：" + name },
          { type: "image_url", image_url: { url } },
        ),
      );
      const { items } = await client.submit("review_wardrobe", [
        { role: "user", content },
      ]);
      if (!Array.isArray(items) || items.length !== group.length)
        throw Error("视觉检视返回的套装数量不符");
      const results = group.map((_, i) => {
        const matches = items.filter((row) => row?.id === i + 1);
        if (matches.length !== 1 || !matches[0].reason)
          throw Error("视觉检视未逐套标明依据");
        return matches[0];
      });
      results.forEach((row, i) => group[i].resolve(row));
    } catch (e) {
      for (const item of group) item.reject(e);
    } finally {
      running = false;
    }
  }
  return {
    flush,
    enqueue: (name, url) =>
      new Promise((resolve, reject) =>
        queue.push({ name, url, resolve, reject }),
      ),
  };
}
