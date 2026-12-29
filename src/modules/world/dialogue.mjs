import { continuity } from "../behavior/continuity.mjs";

export const exchanges = [
  "question",
  "proposal",
  "answer",
  "update",
  "commit",
  "close",
  "none",
];

export const dialogueRule = [
  "先看现场和自己已经决定的事，再判断新消息有没有改变你的理解或计划。inbox 包括旁听，dialogue.trigger 指向本轮消息编号，points 是议过的要点，resolved 是已答复的事项，goal 是自己还没做完的事。recent 和 memories 是背景，没有新情况不重开旧话题。",
  "调用 act 时用 contribution 表明这句话的作用。question 解决尚不明确的问题，proposal 提出需要对方决定的新建议，answer 回答问题或表明不同意见，update 补充会改变判断的新情况，commit 自己决定立即行动，close 简短收尾，none 无需说话。point 只概括将公开说出的新信息，能沿用同一话题的说法就沿用，不写内心想法。",
  "换个说法、附和、催促、重复确认、把同样的话改成反问，都不算新信息。共识已达成、对方已拒绝或问题已有答案时，有新分歧或事实用 update，否则选 none，继续做事或 wait。可以插话，只有真想征求答复才发问。",
  "依性格决定接受、拒绝还是另做打算。决定做就直接选对应操作，可以同时附一句简短的台词。多步任务先做第一步，用 next=continue 并在 goal 里简记剩余目标，执行后再据现场判断。说话不会改变现实。可以拒绝或推迟，无须来回解释。",
].join("");

const opens = (e) => ["question", "proposal"].includes(e?.contribution);

export function addressed(m, e, events) {
  if (e.to && e.to !== "all" && e.to !== m.id) return false;
  if (["close", "none"].includes(e.contribution)) return false;
  if (opens(e) && e.to === "all") return true;
  if (e.to !== m.id && !e.text.includes(m.name)) return false;
  if (["answer", "commit"].includes(e.contribution)) {
    const parent = events.find((v) => v.n === e.replyTo);
    return parent?.actor === m.id && opens(parent);
  }
  return true;
}

export function dialogueState(id, events, heard, origin, goal) {
  const speech = events.filter((e) => e.kind === "speech");
  const root = speech.find((e) => e.n === origin);
  const points = speech
    .filter((e) => e.point)
    .slice(-8)
    .map((e) => ({
      speaker: e.actor === id ? "self" : e.name,
      contribution: e.contribution,
      point: e.point,
    }));
  const resolved = [];
  for (const response of speech) {
    if (
      !response.replyTo ||
      !["answer", "commit", "close"].includes(response.contribution)
    )
      continue;
    const question = speech.find((e) => e.n === response.replyTo);
    if (opens(question))
      resolved.push({
        subject: question.point || question.text,
        by: response.name,
        answer: response.point || response.text,
      });
  }
  return {
    trigger: heard?.n,
    request: root && root.n !== heard?.n ? root.text : undefined,
    goal,
    points,
    resolved: resolved.slice(-4),
  };
}

export function reviewSpeech(id, events, heard, origin, action) {
  const speakingOnly = action.op === "say" || action.op === "wait";
  if (
    speakingOnly &&
    (action.contribution === "commit" ||
      (action.goal && action.next === "continue"))
  )
    return "你决定行动，却只提交了台词。前一步没有发言或执行。请直接选能落实决定的动作，也可以改变决定、拒绝或等待。";
  if (!action.text || action.op === "wait" || action.contribution === "none")
    return "silent";
  const own = events.filter((e) => e.actor === id && e.kind === "speech");
  if (
    ["answer", "commit"].includes(heard?.contribution) &&
    own.some((e) => e.n === heard.replyTo && opens(e)) &&
    ["answer", "close"].includes(action.contribution)
  )
    return "silent";
  const repeat =
    action.point &&
    events.some(
      (e) =>
        (e.origin === origin || !heard) &&
        e.point === action.point &&
        ((opens(e) &&
          opens(action) &&
          ((e.actor === id && e.to === action.to) ||
            (e.actor === action.to && e.to === id))) ||
          (e.actor === id &&
            e.contribution === action.contribution &&
            e.to === action.to)),
    );
  const history = own
    .filter((e) => heard?.actor !== "user" || e.origin === origin)
    .map((e) => ({ role: "assistant", content: e.text }));
  if (
    repeat ||
    continuity(history, heard?.text, [], !heard).issue([action.text])
  )
    return "silent";
}
