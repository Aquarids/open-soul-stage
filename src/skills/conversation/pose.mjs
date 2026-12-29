import { validateClip } from "../../modules/avatar/motion/custom.mjs";

export const pose = {
  description:
    '即兴动作优先用 {"name":"pose","duration":1.6,"target":{"head":-9,"lean":3,"foreR":28,"smile":0.7}}，可选第二个目标 then。按当下的语气搭配 speak，自然收回，无需学动作。画面左L右R。head歪头±20度，lean侧倾±10度，nod低头、shift移重心、gazeX/Y视线、brow眉毛为-1到1。smile、open、closeL/R、bend、liftL/R、stepL/R为0到1。upperL/R抬上臂0至90度，foreL/R抬前臂0至165度，wristL/R摆腕±30度。仅需常规关节组合时不制作新素材。',
  run(ctx, call) {
    const first = call.target;
    if (!first || typeof first !== "object" || Array.isArray(first)) return;
    const second =
      call.then && typeof call.then === "object" ? call.then : first;
    try {
      const duration = Number.isFinite(call.duration)
        ? Math.min(4, Math.max(1, call.duration))
        : 1.7;
      const timing = ctx.growth?.policy?.(ctx.owner, "pose", {
        duration,
        energy: ctx.affect?.energy ?? 0,
        tension: ctx.affect?.tension ?? 0,
      });
      ctx.clip = validateClip(
        {
          duration: timing?.duration ?? duration,
          frames: [
            { ...first, t: timing?.first ?? 0.32 },
            { ...second, t: timing?.second ?? 0.66 },
          ],
        },
        "action",
      );
      ctx.action = "pose";
    } catch {
      ctx.events.push({
        type: "system",
        content: "这次的即兴动作超出模型可用范围，已跳过。",
      });
    }
  },
};
