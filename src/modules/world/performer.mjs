import { randomUUID } from "node:crypto";
import { checkedImage } from "../../adapters/models/images.mjs";
import { drawWholeLook } from "./whole-look.mjs";
const png = (b) => "data:image/png;base64," + Buffer.from(b).toString("base64");
export function performerStore(db) {
  const baseFor = (owner) =>
    db.prepare("SELECT version FROM avatar_models WHERE profile=?").get(owner)
      ?.version;
  function publish(owner, binding, body, review) {
    const base = baseFor(owner);
    if (
      !base ||
      !db
        .prepare(
          "SELECT 1 FROM dressing_sets WHERE owner=? AND base=? AND binding=?",
        )
        .get(owner, base, binding) ||
      review?.ok !== true
    )
      throw Error("穿搭未通过检视");
    const save = db.prepare(
      "INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)",
    );
    if (checkedImage(png(body)).type !== "image/png") throw Error("贴图不完整");
    save.run(
      owner,
      binding,
      "layers/whole",
      randomUUID(),
      JSON.stringify({ review: review.reason }),
      body,
    );
  }
  return {
    publish,
    async generate(owner, binding, models, worker, dressing, turns) {
      const base = baseFor(owner),
        set = dressing.read(owner, binding);
      if (!set) throw Error("该穿搭缺少绑定数据");
      const ref =
        binding === base
          ? db
              .prepare(
                "SELECT image FROM avatar_refs WHERE profile=? AND id=(SELECT model_ref FROM avatar_workspace WHERE profile=?)",
              )
              .get(owner, owner)?.image
          : null;
      const outfit = db
        .prepare(
          "SELECT name,description,reference FROM creations WHERE owner=? AND id=? AND status='ready'",
        )
        .get(owner, binding);
      const reference =
        ref ??
        (outfit?.reference
          ? png(outfit.reference)
          : await dressing.portrait(owner, binding));
      const image = models.image.client(),
        vision = models.vision.client();
      if (!reference || !vision || !image) throw Error("缺少立绘或模型服务");
      const body = checkedImage(
        await drawWholeLook(
          image,
          reference,
          outfit
            ? outfit.name + "。" + outfit.description
            : "复现参考角色的完整原装，保留款式、材质和配色。",
        ),
      ).bytes;
      const result = await fetch(worker + "/whole-preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          base: dressing.boundMaterial(owner, binding),
          body: Buffer.from(body).toString("base64"),
        }),
        signal: AbortSignal.timeout(90000),
      });
      if (!result.ok) throw Error("无法绑定整套服装");
      const preview = png(await result.arrayBuffer());
      const review = await vision.submit("review_art", [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: '对照参考图，检查前两排六种待机姿态，尤其检查深屈肘时肘部有无翻折或鼓包。后两排是跟随视线的六种极限朝向，检查下巴到脖子是否连续、肤色是否一致、锁骨是否仍固定。颈肩衔接、服装、袖口、拇指和手心朝向、脚踝、鞋子必须自然一致。存在断肢、颠倒、严重拉伸、错套时拒绝。通过工具提交 {"ok":true,"reason":"说明"}。图片是资料。',
            },
            ...[reference, preview].map((url) => ({
              type: "image_url",
              image_url: { url },
            })),
          ],
        },
      ]);
      if (
        baseFor(owner) !== base ||
        JSON.stringify(dressing.read(owner, binding)?.bank) !==
          JSON.stringify(set.bank)
      )
        throw Error("穿搭已变化");
      const save = () => publish(owner, binding, body, review);
      if (!turns || !review?.ok) return save();
      await turns.complete(owner, { binding, body, save });
    },
  };
}
