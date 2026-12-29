export function repairPlan(error) {
  if (error.face) return { kind: "face" };
  if (error.mouth) return { kind: "mouth" };
  if (error.redrawHands) return { kind: "hands", id: error.redrawHands };
  if (error.adjustment) return { kind: "fit", adjustment: error.adjustment };
  const reason = error.message;
  if (
    reason.startsWith("视觉定位失败：") &&
    /定位参数错误|坐标不完整|部件框无效|左右颠倒|与关节不匹配|框偏移|眼睛和嘴|中心不在部件内|顺序异常/.test(
      reason,
    )
  )
    return {
      kind: "locate",
      hint: reason + "。请重新对照标尺核对部件位置和左右顺序，通过工具提交。",
    };
  if (!/^(视觉定位失败：|部件定位校验失败：)/.test(reason)) return null;
  const hint = /手腕|elbow|wrist|fore|upper|hand|头发|长发|手臂|双臂|手脚/.test(
    reason,
  )
    ? "把长发收到肩后，双臂向两侧斜下方伸直，袖口贴合手腕。手臂、手指与头发或衣服之间留出白色间隙。"
    : /腿部|衣摆|膝|下摆|裙|knee|ankle|calf|thigh|shoe|hem/.test(reason)
      ? "下摆缩短到膝上，双腿分开，移开遮挡膝盖和脚踝的装饰，完整露出鞋底。"
      : /眼睛|eye|mouth|neck|head/.test(reason)
        ? "头部正对镜头，移开遮住五官和颈部的头发或饰品，清晰画出双眼和嘴。"
        : "重新调整为正面站姿，保留脸和服装特征。四肢之间留白，所有关节清晰，不重叠、不裁切。";
  return { kind: "draw", hint };
}

export async function buildWithRepair({
  ref,
  limit,
  feedback,
  build,
  redraw,
  progress,
  adjust,
  repairHand,
  repairMouth,
  repairFace,
}) {
  let used = 0,
    hint = "";
  progress(used, limit, "");
  if (feedback) ref = await redraw(ref, feedback, 0);
  for (;;) {
    try {
      const result = await build(ref, hint);
      return { ...result, revision: ref.id };
    } catch (error) {
      const plan = repairPlan(error);
      if (!plan || used >= limit) throw error;
      if (plan.kind === "fit" && (!adjust || !adjust(plan.adjustment)))
        throw error;
      if (plan.kind === "face" && !repairFace) throw error;
      if (plan.kind === "mouth" && !repairMouth) throw error;
      if (plan.kind === "hands" && !repairHand) throw error;
      progress(++used, limit, plan.kind);
      if (plan.kind === "face") repairFace(error.message);
      if (plan.kind === "mouth") repairMouth(error.message);
      if (plan.kind === "hands") await repairHand(plan.id);
      hint = plan.kind === "locate" ? plan.hint : "";
      if (plan.kind === "draw") {
        const instruction = [
          plan.hint,
          feedback && "保留用户修改意见：" + feedback,
          used > 1 && "上次调整未能完成绑定，请进一步增大遮挡部位的间距。",
        ]
          .filter(Boolean)
          .join(" ");
        ref = await redraw(ref, instruction, used);
      }
    }
  }
}
