import { randomUUID } from "node:crypto";
import { checkedImage } from "../../adapters/models/images.mjs";
export const poseCount = 12;
export const poseAngles = (arc) =>
  Array.from({ length: poseCount }, (_, i) =>
    Math.round(arc * 90 + ((i + 1) * 90) / (poseCount + 1)),
  );
export async function drawArc(
  draw,
  reference,
  arc,
  feedback = "",
  previous,
  tail,
) {
  const angles = poseAngles(arc);
  const prompt =
    "Draw a professional anime character turnaround animation sprite sheet using the exact same character and complete outfit as the provided reference. Output ONE portrait transparent RGBA PNG, exactly 3 columns and 4 rows (12 equal cells), one complete head-to-toe figure per cell in strict reading order, left-to-right then top-to-bottom. Keep all 12 figures separate with transparent gutters, no grids, text, numbers, ground, or shadows. The input shows FRONT, RIGHT PROFILE and BACK. " +
    (arc === 0
      ? "Only rotate gradually from nearly FRONT toward facing screen-RIGHT. ROW 1: 7,14,21 degrees both eyes and shoulders visible. ROW 2: 28,35,42 degrees mild three-quarter, still both eyes visible. ROW 3: 48,55,62 degrees strong three-quarter. ROW 4: 69,76,83 degrees approaching pure side. Do NOT reach side until last row. Face and toes point further RIGHT each frame. No rear views."
      : "Only rotate from facing screen-RIGHT toward BACK. ROW 1: 97,104,111 degrees near right profile. ROW 2: 118,125,132 degrees diagonal from behind, ear visible. ROW 3: 138,145,152 degrees diagonal rear three-quarter. ROW 4: 159,166,173 nearly rear view. Do not reach the full back until the final frame. Never show front. Nose points RIGHT when visible.") +
    " Exact yaw degrees per cell: " +
    angles.join(", ") +
    ". Every subsequent sprite must visibly progress, no duplicate poses. Orthographic fixed camera. Rotate ONE rigid whole body around vertical spine, no walk cycle. Preserve consistent human anatomy and body proportions, head size, hair length and volume, neck, costume motifs and shoes. Align crown, chin, shoulders, hemline, knees and soles to exactly the same relative heights in every cell and match the reference. Arms relaxed along sides, feet planted. Hair stays behind the shoulders. Keep accessories and hair consistent. No overlapping sprites, no disconnected pieces. " +
    (tail
      ? "Preserve the single original tail."
      : "No tail. Do not add appendages below the hair.") +
    (feedback
      ? "Correct these previous visual defects: " + feedback.slice(0, 500)
      : "");
  const correction = feedback
    ? " 图1是标准三视图，图2（如有）为失败的12帧，仅参考动作间隔。针对检视意见重画并纠正。形体比例以图1为准！用相同身高、相同肩线、腰线、发梢和裙摆位置，不可把头画大，不可缩短腿。" +
      (!tail
        ? "严禁额外尾巴。"
        : arc === 0
          ? "首行尾巴可以逐渐藏入身后，第2行尾巴完全被遮挡；下两行只在人物左侧（画面左边）逐渐露出尾巴，右边禁止出现尾鳍。"
          : "尾鳍始终在画面左侧，最后一行的尾鳍位置必须与图1背向图完全一致。") +
      "输出必须为3列4行等大格子的透明全身图集。"
    : "";
  const out = checkedImage(
    await draw(
      prompt + correction,
      feedback && previous
        ? [
            reference,
            "data:image/png;base64," + Buffer.from(previous).toString("base64"),
          ]
        : reference,
    ),
  );
  if (out.type !== "image/png") throw Error("转身原画需要透明 PNG");
  return out.bytes;
}

async function render(worker, path, data, signal) {
  for (let attempt = 0; attempt < 20; attempt++) {
    signal?.throwIfAborted();
    const res = await fetch(worker + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(90000)])
        : AbortSignal.timeout(90000),
    });
    if (res.status === 409) {
      await res.body?.cancel();
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }
    if (!res.ok)
      throw Error((await res.json().catch(() => ({}))).error ?? "转身试演失败");
    return res;
  }
  throw Error("转身渲染服务忙，请稍后重试");
}
export async function referenceViews(actor, worker, signal) {
  const res = await render(worker, "/turn-reference", actor, signal);
  return (
    "data:image/png;base64," +
    Buffer.from(await res.arrayBuffer()).toString("base64")
  );
}
const pic = (url) => ({ type: "image_url", image_url: { url } });
export async function reviewArc({
  worker,
  actor,
  arc,
  bytes,
  reference,
  eyes,
  signal,
  onProof,
  registered = false,
  widthChecked = false,
}) {
  const encoded = Buffer.from(bytes).toString("base64");
  const { frames, metrics, proof, corrected, faults } = await (
    await render(
      worker,
      "/inspect-arc",
      {
        actor: {
          base: actor.base,
          body: actor.body,
          sheets: [null, null, null, ...actor.sheets.slice(3)],
        },
        arc,
        bytes: encoded,
        registered,
        widthChecked,
      },
      signal,
    )
  ).json();
  if (frames?.length !== poseCount || metrics?.length !== poseCount + 2)
    throw Error("转身帧不完整");
  onProof?.(proof, metrics);
  if (!Array.isArray(faults)) throw Error("转身检视服务未完成宽度测量");
  if (faults.length)
    throw Object.assign(Error("相邻帧轮廓跳变：" + faults.join("；")), {
      artwork: true,
    });
  const review = await eyes.submit(
    "review_art",
    [
      {
        role: "user",
        content: [
          {
            type: "text",
            text:
              "第一张图为真实正侧背站姿。第二张是工作台实际播放序列，按从左到右、先上后下共14格。首末金框为实际常驻模型，中间12张是等比绘制的完整转身姿态。方向为" +
              (arc === 0
                ? "正面逐渐转到面朝画面右侧的侧身"
                : "面朝画面右侧的侧身逐渐转到背面") +
              "。检查每格及首末交接，淡蓝横线是身高基准，青色竖线是头、肩、腰、腿的轮廓标记，重点检查前两格及最后两格的宽度突变。对照肩颈、衣领、腰线、裙摆、膝盖、鞋和发长。不允许肩或领子盖脸、头身分离、腿明显拉长、身体明显横向膨胀、错装、明显缺肢、反转、缺帧、脚明显跳高。正常透视遮挡、细小花纹差别、角度间隔不等和轻微停顿可以接受。判断实际动态是否可用，给出ok和reason，拒绝时具体说明格号及如何修正。",
          },
          pic(reference),
          pic("data:image/png;base64," + proof),
        ],
      },
    ],
    signal,
  );
  if (review?.ok !== true)
    throw Object.assign(
      Error(String(review?.reason || "转身检视未通过").slice(0, 400)),
      { artwork: true },
    );
  return {
    frames,
    bytes: corrected ?? encoded,
    review: String(review.reason || "检视通过").slice(0, 400),
    metrics,
  };
}
export async function produceArc({
  worker,
  actor,
  reference,
  arc,
  models,
  signal,
  repairs = 2,
  report = () => {},
  draft,
  onDraft,
  onProof,
  charge,
  reason = "",
  previous,
  registered = false,
  widthChecked = false,
}) {
  const eyes = models.vision.client(),
    draw = models.image.client();
  if (!eyes || !draw) throw Error("需要开启图像生成与视觉检查");
  let feedback = reason;
  for (let attempt = 0; attempt <= repairs; attempt++) {
    signal?.throwIfAborted();
    let bytes = attempt === 0 ? draft : undefined;
    if (!bytes) {
      report(
        (feedback ? "返修" : "绘制") +
          (arc ? "侧面到背面" : "正面到侧面") +
          " · 12 帧",
      );
      charge?.("image");
      bytes = await drawArc(
        draw,
        reference,
        arc,
        feedback,
        previous,
        !!actor.base.rig.sprite.tail,
      );
      onDraft?.(bytes, feedback);
    }
    report("逐帧检视转身与首尾衔接");
    try {
      charge?.("vision");
      return await reviewArc({
        worker,
        actor,
        arc,
        bytes,
        reference,
        eyes,
        signal,
        onProof,
        registered: registered && attempt === 0 && !!draft,
        widthChecked: widthChecked && attempt === 0 && !!draft,
      });
    } catch (error) {
      if (
        !error.artwork &&
        !/^(转身第|转身人物|转身缺少|转身相邻|原画缺少|原画重叠|缺少躯干)/.test(
          error.message,
        )
      )
        throw error;
      feedback = error.message;
      previous = bytes;
      report("转身检视退回：" + feedback);
      if (attempt === repairs) throw Error("转身检视未通过：" + feedback);
    }
  }
}

export function publishArcs(db, owner, binding, items) {
  if (
    items.length !== 2 ||
    items.some(
      (v) => !v?.review || v.frames?.length !== poseCount || !v.bytes?.length,
    )
  )
    throw Error("两段转身均须通过检视");
  db.exec("SAVEPOINT turn_pair");
  try {
    const insert = db.prepare(
      "INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)",
    );
    for (const [i, { frames, review, bytes }] of items.entries()) {
      insert.run(
        owner,
        binding,
        "layers/" + (i + 1),
        randomUUID(),
        JSON.stringify({
          frames,
          review,
          continuous: true,
          widthChecked: true,
        }),
        Buffer.from(bytes, "base64"),
      );
    }
    db.exec("RELEASE turn_pair");
  } catch (e) {
    db.exec("ROLLBACK TO turn_pair; RELEASE turn_pair");
    throw e;
  }
}
