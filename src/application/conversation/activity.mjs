import { heldBack } from "../../modules/behavior/judgment.mjs";
export function groundActivity(turn, here, report, round) {
  const activity = here.activity;
  const play = turn.skills.find((s) => s.name === "activity");
  if (
    !heldBack(turn) &&
    turn.choice === "accept" &&
    (!activity || activity.winner) &&
    here.activities?.length === 1 &&
    /下棋|来一盘|来一局|一起玩|下.{1,8}棋/.test(report) &&
    !play &&
    turn.skills.every((s) => ["speak", "wait", "still"].includes(s.name))
  ) {
    turn.skills = turn.skills.filter((s) => s.name === "speak");
    turn.skills.unshift({
      name: "activity",
      op: "start",
      id: here.activities[0].id,
    });
  }
  if (play?.op === "start" && !play.id && here.activities?.length === 1)
    play.id = here.activities[0].id;
  if (
    activity &&
    !activity.winner &&
    !activity.paused &&
    activity.count &&
    turn.choice === "accept" &&
    report === "【互动请求】我想悔一步棋，你同意吗？" &&
    !play
  ) {
    turn.skills = turn.skills.filter((s) => s.name === "speak");
    turn.skills.unshift({ name: "activity", op: "undo" });
  }
  if (
    activity?.options?.length &&
    !turn.skills.some((s) => s.name === "activity" && s.op === "undo")
  ) {
    const legal =
      play &&
      ["move", "resign", "pause", "leave", "undo"].includes(play.op) &&
      (play.op !== "move" ||
        activity.options.some((o) => o.index === play.index));
    if (!legal && !heldBack(turn) && round < 2) {
      return "现在轮到你。请按自己的意愿用 activity 的 move 选择 here.activity.options 中的一个数字 index，或选择 pause、resign。可以同时说话。";
    }
    if (!legal) {
      turn.skills = turn.skills.filter((s) => s.name === "speak");
      turn.skills.unshift({ name: "activity", op: "pause" });
    }
  }
}
