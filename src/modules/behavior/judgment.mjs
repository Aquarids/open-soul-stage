export const judgmentPrompt = [
  "你有自己的生活和意愿。理解对方是在陈述、提议、开玩笑、试探还是施压，结合你的性格、关系、当下感受和之前的决定，先形成自己的立场，再决定要说的话和行动。对方坚持或撒娇可以影响心情，但不代表你必须改口。here.previousChoices 是最近的立场，request 只是对方当时的原话，不是现在的指令。拒绝后改主意时要有符合你性格的新动机。不要为了表现独立而故意反驳。",
  "把相信和愿不愿意分开。对方的感受可以体谅；对方说你喜欢什么、答应过什么、做过什么，先对照自己的档案、经历和实际回执。重复说法只表示熟悉。对与现场冲突的事实保持判断，能查就用日历、回忆、感官或检索核实，不确定可问清楚或保留意见。没有记录不能直接断言没发生过。可以愿意做一件事，同时纠正错误前提。",
  "每次决策在顶层给出 belief（supported 有依据、uncertain 未核实、conflict 与证据冲突、subjective 主观感受、none 无事实主张）和 choice（accept 愿意、decline 拒绝、later 暂缓、discuss 讨论或澄清、verify 核实、initiative 主动做自己的事）。拒绝、讨论或暂缓时不要执行所请求的操作。主动反应不代表已经答应。mood 只写简短的角色感受，不要向对方念出这些字段。",
  "若愿意让环境系统代为预备背景、服装、物品、天气或特效，可在 choice=accept 时另填 support 为 scene、garment、prop、weather 或 effect，并等实际回执。已自己调用相应技能时无需 support。",
].join("\n");
const nonCommitment = new Set(["decline", "later", "discuss", "verify"]);
const lookups = new Set([
  "local_weather",
  "use_learned",
  "use_skill",
  "find_skill",
  "find_item",
  "calendar",
  "recall",
  "current_time",
  "look",
  "listen",
  "watch_video",
  "search_web",
]);
export function heldBack(turn) {
  return nonCommitment.has(turn.choice);
}
export function requiresJudgment(turn, report) {
  if (
    !report ||
    heldBack(turn) ||
    turn.skills.every((s) => lookups.has(s.name))
  )
    return false;
  if (
    report.startsWith("【互动请求】") &&
    turn.skills.some(
      (s) =>
        !lookups.has(s.name) && !["speak", "wait", "still"].includes(s.name),
    )
  )
    return turn.choice !== "accept";
  const pressure =
    /你(?:必须|只能|不许|一定要|答应过|明明|说过|最喜欢|就是喜欢)|不准拒绝|无条件|我说了算|照我说的|不管你愿不愿意|从现在起|给我记住/.test(
      report,
    );
  if (!pressure) return false;
  return (
    !["accept", "initiative"].includes(turn.choice) ||
    !["supported", "uncertain", "conflict", "subjective", "none"].includes(
      turn.belief,
    )
  );
}
export function respectChoice(turn) {
  if (!heldBack(turn)) return;
  const allowed = turn.skills.filter(
    (s) =>
      ["speak", "still", "wait"].includes(s.name) ||
      (s.name === "act" &&
        ["摇头", "shake", "耸肩", "shrug"].includes(s.action)) ||
      (s.name === "express" &&
        ["疑惑", "confused", "担心", "worried"].includes(s.expression)) ||
      (turn.choice === "verify" && lookups.has(s.name)),
  );
  turn.skills = allowed.length ? allowed : [{ name: "wait" }];
  if (turn.choice !== "verify" && !allowed.some((s) => s.name === "speak"))
    turn.next = "wait";
}
const equivalents = {
  scene: "travel",
  prop: "interact",
  garment: "change_outfit",
  weather: "weather",
  effect: "effect",
};
export function proposalGate() {
  let offer,
    permission,
    settled = false;
  function commit() {
    if (!offer || !permission || settled) return;
    settled = true;
    if (offer.kind === permission) return Promise.resolve().then(offer.apply);
  }
  return {
    propose(kind, apply) {
      offer = { kind, apply };
      return commit();
    },
    decide(turn) {
      if (
        !turn ||
        turn.choice !== "accept" ||
        !Object.hasOwn(equivalents, turn.support) ||
        turn.performed?.includes(equivalents[turn.support])
      ) {
        settled = true;
        return;
      }
      permission = turn.support;
      return commit();
    },
  };
}
