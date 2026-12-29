import { heldBack } from "./judgment.mjs";

export const goalPrompt =
  '你可以自己决定是否答应。接受一件需要多步完成的事时，在顶层给目标 goal，例如 {"kind":"rejoin"}、{"kind":"travel","target":"公园"}、{"kind":"wear","target":"原装"}、{"kind":"hold","target":"茶杯"}。决定立刻入睡时用 {"kind":"sleep"}，说完晚安一起提交 sleep。scene.pendingGoal 是你已经决定做、但尚未实现的事。根据实际状态继续做下一步，改变主意可以用 choice=decline 或 later。不能把说过的话、换好衣服、原地走路当成已经见面。选择离镜后若决定出来陪对方，即使对方在另一个房间，也要用 rejoin。';

export function declaredGoal(turn, here) {
  if (heldBack(turn)) return null;
  const goal = turn.goal;
  if (goal?.kind === "rejoin") return { kind: "rejoin" };
  if (
    ["wear", "hold", "travel"].includes(goal?.kind) &&
    typeof goal.target === "string" &&
    goal.target.trim()
  )
    return { kind: goal.kind, target: goal.target.trim().slice(0, 60) };
  if (here.visibleToUser !== false) return;
  const said = [
    turn.skills.find((s) => s.name === "speak")?.text,
    ...(turn.followups ?? []),
  ]
    .filter(Boolean)
    .join(" ");
  if (
    /不想|不去|不出来|不回去|不能|别急着|要是|如果|假如|[“「]|[?？]|等会儿再|待会儿再|让我|你说|你叫|你快|你现在|你马上|你这就|你出来/.test(
      said,
    )
  )
    return;
  if (
    /(?:这就|马上|立刻|现在就|我就|我这就)(?:出来|过来|去找你|回到你身边|过去陪你)|(?:就出来|出来了)陪你|我来找你了|我到你身边了/.test(
      said,
    )
  )
    return { kind: "rejoin" };
}

export function reconcileGoal(turn, event, here) {
  let declared = declaredGoal(turn, here);
  if (
    declared === undefined &&
    turn.choice === "accept" &&
    event.scene?.fresh &&
    here.visibleToUser === false &&
    !event.scene.viewerMovement &&
    /出来陪我|快出来|回到我身边|来找我|过来陪我|回来陪我|来我这里/.test(
      event.message ?? "",
    ) &&
    !/别|不用|不要|如果|假如|不许/.test(event.message ?? "")
  )
    declared = { kind: "rejoin" };
  const goal = declared === undefined ? event.scene?.pendingGoal : declared;
  if (
    goal?.kind !== "rejoin" ||
    here.visibleToUser !== false ||
    here.stage?.busy ||
    event.projects?.has("rejoin")
  )
    return declared;
  if (
    turn.skills.some((s) => s.name === "travel" && !s.prepareOnly) &&
    turn.skills.some((s) => s.name === "interact" && s.operation === "return")
  ) {
    turn.skills = turn.skills.filter((s) => s.name === "travel");
    return goal;
  }
  const eligible = turn.skills.every(
    (s) =>
      ["speak", "act", "walk_to", "wait", "still", "rejoin"].includes(s.name) ||
      (s.name === "interact" && s.operation === "return"),
  );
  if (!eligible) return declared;
  if (
    !declared &&
    (event.scene?.fresh || turn.skills.some((s) => s.name === "speak"))
  )
    return declared;
  turn.skills = [{ name: "rejoin" }];
  turn.next = "continue";
  turn.followups = [];
  return goal;
}
export function outcome(goal, services, id) {
  if (!goal) return;
  const world = services.world?.snapshot?.(id),
    stage = services.interaction?.snapshot(id);
  switch (goal.kind) {
    case "face":
      return world?.facing === goal.target ? "done" : "open";
    case "stroll":
      return (
        goal.target === "stop"
          ? !world?.route?.speed
          : world?.route?.speed && world.facing === goal.target
      )
        ? "done"
        : "open";
    case "rejoin":
      return !world
        ? "unavailable"
        : stage?.phase
          ? "pending"
          : !world.viewer && !stage?.away
            ? "done"
            : "open";
    case "travel":
      return !world
        ? "unavailable"
        : world.place?.name === goal.target ||
            world.location === goal.target ||
            (goal.target === "客厅" && world.location === "home")
          ? "done"
          : world.job?.error
            ? "failed"
            : world.job
              ? "pending"
              : "open";
    case "wear": {
      const catalog = services.studio?.catalog(id);
      if (!catalog) return "unavailable";
      if (catalog.wearing === goal.target) return "done";
      const item = catalog.items?.find(
        (i) => i.kind === "outfit" && i.name === goal.target,
      );
      return item?.status === "failed"
        ? "failed"
        : ["working", "queued"].includes(item?.status)
          ? "pending"
          : "open";
    }
    case "leave":
      return !stage ? "unavailable" : stage.away ? "done" : "open";
    case "return":
      return !stage ? "unavailable" : stage.away ? "open" : "done";
    case "put_down":
      return !stage ? "unavailable" : stage.held ? "open" : "done";
    case "pick_up":
      return !stage
        ? "unavailable"
        : stage.held && (!goal.target || stage.held.id === goal.target)
          ? "done"
          : "open";
    case "hold":
      return !stage
        ? "unavailable"
        : stage.held?.name === goal.target
          ? "done"
          : stage.phase
            ? "pending"
            : "open";
  }
}
