import { publishArcs, produceArc, referenceViews } from "./turn-sequence.mjs";
import { useTools } from "../runtimes/service.mjs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { checkedImage } from "../../adapters/models/images.mjs";

const picture = (url) => ({ type: "image_url", image_url: { url } });
export async function necklineProof(ref) {
  const { ffmpeg } = await useTools("production");
  return new Promise((resolve, reject) => {
    const child = spawn(
      ffmpeg,
      [
        "-v",
        "error",
        "-f",
        "image2pipe",
        "-c:v",
        "png",
        "-i",
        "pipe:0",
        "-vf",
        "crop=iw/3:ih*0.55:iw/3:0,scale=768:-1:flags=lanczos,format=rgba,split[fg][bg];[bg]drawbox=c=0x394460@1:t=fill:replace=1[canvas];[canvas][fg]overlay=format=rgb",
        "-frames:v",
        "1",
        "-c:v",
        "png",
        "-f",
        "image2pipe",
        "pipe:1",
      ],
      { windowsHide: true, timeout: 18000, stdio: ["pipe", "pipe", "ignore"] },
    );
    const chunks = [];
    child.stdout.on("data", (c) => chunks.push(c));
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.once("close", (code) =>
      code
        ? reject(Error("侧面近景渲染失败"))
        : resolve(Buffer.concat(chunks).toString("base64")),
    );
    child.stdin.end(Buffer.from(ref, "base64"));
  });
}
export function turnRepair(db, world, dressing, models, worker, settings) {
  const jobs = new Map();
  const approvedTiles = new Map();
  async function run(owner, signal, pending, audit) {
    const kit = world.kit,
      binding = audit?.binding ?? kit.costume(owner),
      before = kit.view(owner, binding);
    const limit = pending
      ? 1
      : Math.min(audit ? 3 : 2, settings().avatarRepairLimit);

    if (pending && pending.binding !== binding) throw Error("穿搭已变化");
    if ((!pending && !before.whole) || !before.rear || !before.profile)
      throw Error("缺少整套三视图");
    const draw = models.image.client(),
      eyes = models.vision.client();
    if (!draw || !eyes) throw Error("需要图像生成和视觉检查");
    const data = (b) => Buffer.from(b).toString("base64");
    const actor = {
      base: dressing.boundMaterial(owner, binding),
      body: data(pending?.body ?? kit.file(owner, before.whole)),
      sheets: [...before.sheets, before.profile, before.rear].map((o) => ({
        bytes: data(kit.file(owner, o.id)),
        frames: o.frames,
      })),
    };
    const plate = async (candidate) => {
      let res;
      for (let n = 0; n < 8; n++) {
        res = await fetch(worker + "/profile-plate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor, candidate }),
          signal,
        });
        if (res.status !== 409) break;
        await new Promise((resolve) => setTimeout(resolve, 1250));
      }
      if (!res.ok) throw Error("侧身试演未完成 " + res.status);
      return res.json();
    };
    const original = await plate();
    const revision = [
      before.whole,
      before.profile.id,
      before.rear.id,
      ...before.sheets.map((s) => s.id),
    ].join("_");
    const saveDraft = (slot, bytes) =>
      audit?.saveDraft?.(revision, slot, bytes);
    const draft = (slot) => audit?.loadDraft?.(revision, slot);

    const tileKey = owner + ":" + original.tile;
    let validatedTile;
    const url = (s) => "data:image/png;base64," + s;
    let reference = url(original.ref),
      side;
    const assess = async (proof, ref) =>
      eyes.submit("review_art", [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: '图一是人物穿搭参照，图二是待验收的侧面，图三为待验收的实际侧面特写。仔细对照胸口纽扣、围裙和衣服前襟应该在画面右边，背部不应有向左隆起的胸口或第二套领结。胸口反向必须拒绝。重点检查下巴到领口之间的脖子。若背景或头发穿过应是皮肤的位置、用米白色无纹理素体假脖子、脖子断开、肩膀有洞，必须拒绝。头发遮挡后颈可以，面朝画面右方，衣服一致。通过工具提交 {"ok":true,"reason":"简短依据和改法"}。',
            },
            picture(reference),
            picture(url(proof)),
            picture(url(await necklineProof(ref))),
          ],
        },
      ]);
    const inspect = audit
      ? await audit.check(actor, original)
      : await assess(original.ref, original.ref);
    if (audit ? inspect.side === true : !inspect?.ok) {
      let reason = inspect?.reason ?? "修补肩颈连接";
      for (let i = 0; i < Math.max(1, limit); i++) {
        signal.throwIfAborted();
        console.info("[turn-repair] profile", i + 1);
        const reusable =
          i === 0 && (draft("piece") ?? (audit && approvedTiles.get(tileKey)));
        const raw = reusable
          ? { bytes: reusable }
          : checkedImage(
              await draw(
                "图一是待修复的朝右侧面头部和躯干单个图层，图二是穿搭参照。只输出图一同样构图同样朝向的单个透明背景PNG部件，头顶到衣摆，不含手臂、袖子、手、腿、尾巴或其他视图。保持头发与轮廓尺寸和姿态。衣服正面必须和鼻尖一样朝画面右侧→，衣服的胸部、前襟和纽扣必须全部在右边，不能在后背画出第二个胸口。若原图前后颠倒，按照图二的正面服装重新构造衣身，背后是平坦的背部。把垂在颈前的发束挪到脖子后面，清晰露出连贯的皮肤。修复下巴到衣领的完整自然颈部，颈部肤色与面颊一致，去除素体假脖子和肩关节圆洞，布料自然覆盖肩部，保留衣领、头发、五官、画风和服饰细节。禁止文字、阴影、分格。检视意见：" +
                  reason,
                [url(original.tile), reference],
              ),
            );
        try {
          const result = await plate(data(raw.bytes)),
            review = await assess(result.proof, result.ref);
          if (review?.ok !== true)
            throw Error(String(review?.reason || "侧身检视失败"));
          side = {
            frames: before.profile.frames,
            bytes: Buffer.from(result.bytes, "base64"),
            review: review.reason,
          };
          saveDraft("piece", raw.bytes);
          validatedTile = raw.bytes;
          reference = url(result.ref);
          break;
        } catch (e) {
          reason = e.message.slice(0, 180);
          console.warn("[turn-repair] profile rejected", reason);
        }
      }
      if (!side) throw Error("侧身检视失败");
    }
    const stamp = () => {
      const v = kit.view(owner, binding);
      if (
        audit &&
        !db
          .prepare(
            "select 1 from avatar_models m where m.profile=? and (m.version=? or exists(select 1 from creations where owner=m.profile and base=m.version and id=? and status='ready' and kind='outfit'))",
          )
          .get(owner, binding, binding)
      )
        throw Error("穿搭已归档");
      return JSON.stringify([
        audit ? binding : kit.costume(owner),
        v.whole,
        v.profile?.id,
        v.rear?.id,
        ...v.sheets.map((s) => s.id),
      ]);
    };
    const expected = JSON.stringify([
      binding,
      before.whole,
      before.profile.id,
      before.rear.id,
      ...before.sheets.map((s) => s.id),
    ]);
    if (side)
      actor.sheets[3] = { frames: side.frames, bytes: data(side.bytes) };
    const ref = await referenceViews(actor, worker, signal);
    const items = [];
    for (const arc of [0, 1]) {
      const slot = "turn12:" + arc;
      const saved = draft(slot);
      const existing =
        !saved &&
        !side &&
        !pending &&
        actor.sheets[arc + 1].frames.length === 12;
      const item = await produceArc({
        actor,
        worker,
        reference: ref,
        arc,
        models,
        signal,
        repairs: settings().avatarRepairLimit,
        draft:
          saved ??
          (existing
            ? Buffer.from(actor.sheets[arc + 1].bytes, "base64")
            : undefined),
        registered: existing,
        widthChecked: existing && before.sheets[arc + 1].widthChecked,
        onDraft: (bytes) => saveDraft(slot, bytes),
        reason: inspect?.ok ? "" : String(inspect?.reason ?? ""),
        report: (s) => console.info("[turn-repair]", s),
      });
      items.push({ ...item, bytes: Buffer.from(item.bytes, "base64") });
      actor.sheets[arc + 1] = { frames: item.frames, bytes: item.bytes };
    }
    signal.throwIfAborted();
    if (audit) {
      const final = await audit.check(actor, await plate(), true);
      if (final.ok !== true) {
        if (final.side) saveDraft("piece", null);
        for (const i of final.arcs ?? [])
          if ([1, 2].includes(i)) saveDraft("turn12:" + (i - 1), null);
        throw Error("复检未通过 " + String(final.reason).slice(0, 200));
      }
    }
    db.exec("SAVEPOINT turns");
    try {
      if (stamp() !== expected || items.length !== 2)
        throw Error("当前穿搭已变化");
      pending?.save();
      if (side)
        db.prepare(
          "INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)",
        ).run(
          owner,
          binding,
          "layers/profile",
          randomUUID(),
          JSON.stringify({
            frames: side.frames,
            review: side.review,
            connected: true,
          }),
          side.bytes,
        );
      publishArcs(db, owner, binding, items);
      db.exec("RELEASE turns");
    } catch (e) {
      db.exec("ROLLBACK TO turns; RELEASE turns");
      throw e;
    }
    if (audit)
      for (const k of ["piece", "turn12:0", "turn12:1"]) saveDraft(k, null);
    if (audit && validatedTile) approvedTiles.set(tileKey, validatedTile);
    return audit ? "已按复检结果更新" : "两段转身共 24 帧已通过检视并启用。";
  }
  return {
    inspect: (owner, audit, signal = AbortSignal.timeout(1200000)) =>
      run(owner, signal, null, audit),
    waiting: (id) => jobs.get(id),
    complete(id, pending) {
      if (jobs.has(id)) throw Error("转身检修中");
      const task = run(id, AbortSignal.timeout(900000), pending).finally(() =>
        jobs.delete(id),
      );
      jobs.set(id, task);
      return task;
    },
    repair(id, signal = AbortSignal.timeout(900000)) {
      if (jobs.has(id)) return jobs.get(id);
      const task = run(id, signal).finally(() => jobs.delete(id));
      jobs.set(id, task);
      return task;
    },
  };
}
