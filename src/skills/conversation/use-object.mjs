import { setTimeout as delay } from "node:timers/promises";
export const objectSkill = {
  description:
    "与当前物件互动，按 here.objects 的 uid 和 actions 调用 use_object。只可使用对应物件当前列出的操作，开关用 on 指定状态。走近用户请用 walk_to 的 near。自动起身、绕障、走到交互点。由你决定是否愿意。组合动作每次一步，next=continue，完成后按实况继续。不要用口头描述替代操作。",
  async run(ctx, call) {
    const motion = ctx.world.operate(ctx.owner, call);
    ctx.worldChanged = true;
    ctx.updateWorld?.();
    await delay(Math.max(0, motion.end - Date.now()), undefined, {
      signal: ctx.signal,
    });
    const snapshot = ctx.world.snapshot(ctx.owner);
    if (!snapshot.shared && call.op === "drink")
      ctx.growth?.workshop?.runtime?.fire(
        ctx.owner,
        "onLife",
        "character",
        snapshot,
        { life: { kind: "drink", amount: 1 } },
      );
    ctx.growth?.workshop?.runtime?.fire(ctx.owner, "onUse", "world", snapshot, {
      objectId: motion.uid,
    });
    ctx.updateWorld?.();
  },
};

const meaning = {
  approach: "靠近",
  sit: "落座",
  stand: "起身",
  pick_up: "拿起",
  drink: "喝一口",
  put_down: "放回",
  toggle: "开关",
};
export function objectOptions(objects) {
  return (objects ?? [])
    .map((o) => ({
      uid: o.uid,
      ops: o.actions?.filter((op) => Object.hasOwn(meaning, op)),
    }))
    .filter((o) => o.ops?.length);
}
export function objectHelp(options) {
  return options
    .map(
      (o) =>
        o.uid + "=" + o.ops.map((op) => op + "(" + meaning[op] + ")").join("/"),
    )
    .join("，");
}
