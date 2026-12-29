import { bounded } from "../../core/interaction/bounded.mjs";
import { skills } from "../../skills/conversation/index.mjs";

function expectation(call) {
  if (call.prepareOnly) return;
  switch (call.name) {
    case "face":
      return { kind: "face", target: call.direction };
    case "stroll":
      return { kind: "stroll", target: call.stop ? "stop" : call.direction };
    case "rejoin":
      return { kind: "rejoin" };
    case "travel":
      return { kind: "travel", target: call.place };
    case "change_outfit":
      return { kind: "wear", target: call.title };
    case "interact":
      if (call.operation === "make" && call.item)
        return { kind: "hold", target: call.item };
      if (["leave", "return", "put_down", "pick_up"].includes(call.operation))
        return { kind: call.operation, target: call.id };
  }
}
export async function executePlan(plan, ctx, signal, timeoutOverride) {
  for (const item of plan.calls) {
    signal.throwIfAborted();
    ctx.expected = expectation(item) ?? ctx.expected;
    const timeout =
      timeoutOverride ??
      ([
        "repair_avatar",
        "inspect_space",
        "diagnose_prop",
        "interact",
        "travel",
        "furniture",
        "learn",
      ].includes(item.name)
        ? 730000
        : 180000);
    ctx.signal = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
    const runtime = ctx.growth?.workshop?.runtime;
    const hook = (event) =>
      runtime?.fire(
        ctx.owner,
        event,
        "character",
        ctx.world?.snapshot?.(ctx.owner),
        { skill: item.name },
      );
    try {
      hook("beforeSkill");
      await bounded(
        Promise.resolve((ctx.skills ?? skills)[item.name].run(ctx, item)),
        ctx.signal,
      );
      hook("afterSkill");
      if (
        item.name === "interact" &&
        ["pick_up", "offer", "put_down"].includes(item.operation) &&
        !ctx.issue
      ) {
        const stage = ctx.interaction?.snapshot(ctx.owner);
        const objectId = item.id ?? stage?.held?.id;
        if (objectId)
          runtime?.fire(
            ctx.owner,
            "onUse",
            "world",
            { ...ctx.world.snapshot(ctx.owner), items: stage?.items },
            { objectId },
          );
      }
    } catch (error) {
      signal.throwIfAborted();
      const arranging = item.name === "arrange";
      if (!arranging && ctx.signal.aborted)
        ctx.blocked?.add(item.name + ":" + (item.operation ?? ""));
      const furniture = item.name === "furniture";
      const activity = item.name === "activity";
      const object = item.name === "use_object";
      const life = item.name === "daily_life";
      const reason =
        (object || life) &&
        ["object_state", "position_conflict"].includes(error?.code)
          ? error.message
          : activity && error?.code === "activity_state"
            ? error.message
            : item.name === "change_outfit" &&
                [
                  "invalid creation",
                  "studio_unavailable",
                  "换装目标已更改",
                  "这套衣服还不能穿。",
                  "当前穿搭已变化",
                  "搭配名称或单品无效",
                  "搭配名称已使用",
                ].includes(error?.message)
              ? error.message
              : furniture && error?.phase
                ? error.phase + "_" + error.code
                : arranging &&
                    [
                      "布置数量有误",
                      "未知操作",
                      "物件位置无效",
                      "场景已切换",
                      "布置已变化，请刷新",
                      "请先使用分层场景",
                      "未找到该物件",
                      "物件不可用或数量已达上限",
                      "操作不适用于此物件",
                    ].includes(error?.message)
                  ? error.message
                  : ctx.signal.aborted
                    ? "timeout"
                    : "execution";
      ctx.issue = {
        ...(item.name === "furniture"
          ? {
              feedback:
                error?.feedback || "未能完成，先核对已有家具和可用朝向。",
            }
          : {}),
        skill: item.name,
        operation: activity || object || life ? item.op : item.operation,
        reason,
        ...(arranging ? { rolledBack: true } : {}),
      };
      ctx.unavailable = true;
      console.warn(
        "[skill-error]",
        ctx.owner,
        JSON.stringify({
          skill: item.name,
          reason,
          ...(life
            ? {
                op: item.op?.split?.(":")[0],
                room: ctx.here?.place,
                hasTarget: !!item.target,
                code: error?.code ?? error?.name,
              }
            : {}),
          ...(object
            ? {
                op: item.op,
                uid:
                  ctx.here?.objects?.find((o) => o.uid === item.uid)?.uid ??
                  "unknown",
                form: ctx.here?.form,
              }
            : {}),
          ...(activity
            ? {
                op: item.op,
                index: item.index,
                turn: ctx.here?.activity?.turn,
                hasRevision: !!ctx.here?.activity?.revision,
                code: error?.code ?? error?.name,
              }
            : {}),
          ...(item.name === "change_outfit"
            ? {
                hasTitle: !!item.title,
                hasPieces: !!item.pieces,
                code: error?.code ?? error?.name,
              }
            : {}),
        }),
      );
      if (life || object || activity || item.name === "change_outfit") {
        ctx.followupsInvalid = true;
        break;
      }
      if (arranging) {
        ctx.followupsInvalid = true;
        break;
      }
      ctx.events.push({
        type: "system",
        content: furniture
          ? "家具暂未摆放，保留原布置（" + reason + "）。"
          : "这个动作暂时做不了，可以继续聊天。",
      });
    }
  }
}
