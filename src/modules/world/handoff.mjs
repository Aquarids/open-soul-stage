export function handoffMode(call) {
  const text = typeof call.description === "string" ? call.description : "";
  if (
    /(?:整盘|整碗|整件|整盒|整杯|整个|整份|连[盘碗盒]|双手.{0,6}(?:端|递|托|捧)|两手.{0,6}(?:端|递|托|捧))/.test(
      text,
    ) &&
    !/(?:夹起|舀起|喂给|喂到|喂一|喂我)/.test(text)
  )
    return "whole";
  if (["whole", "portion"].includes(call.mode)) return call.mode;
  return /夹[起出取着一]|舀|挑起|喂|取出|取一|拿一|摘一|分一|递一[枝支块片颗粒个口]|一小部分|一小口/.test(
    text,
  )
    ? "portion"
    : "whole";
}
const goals = {
  carry:
    "正面全身站立，物品在腰胸之间，按指定握法自然展示。只呈现拿好物品的状态，不提前取出部分，不主动添加工具。明确双手端托时，两手都接触同一物品或容器。",
  whole:
    "把原图中完整的物品连同容器作为一个整体递向镜头。保持参考图的承托方式，指定双手时两只手分别在两侧稳稳托住同一物品或容器。内容物保持原位，不另拿工具，不单独取出任何部分。",
  lift: "取起阶段。低头看手中物品，从原物中取出指定部分，按要求握住工具或直接用手，其余部分留在原处。刚取起，尚未递到镜头前。",
  offer:
    "递送阶段。延续上一张已取起的那一部分和抓握方式，保持容器与工具的一致性，把取出的部分伸到观看者面前。",
};
export function handoffPlan(kind, name, brief) {
  const goal = goals[kind];
  if (!goal) throw Error("未知交互阶段");
  const framing =
    kind === "carry"
      ? "双脚自然并拢，头顶到脚底占画高约94%，完整入画。"
      : kind === "lift"
        ? "正面上半身中景。"
        : "第一人称接收视角的半身近景，角色微笑看向镜头。手臂有自然透视，前景物件明显放大，不遮住眼睛，不画接收者。";
  const target =
    "物品：" + name + "。动作意图：" + brief + "。本帧只检查这个阶段：" + goal;
  return {
    draw: framing + target,
    review:
      "第一张为参考，第二张为本帧。检查身份、手与物品接触和本阶段要求。后续阶段的动作不应提前出现在本帧。" +
      target,
  };
}
