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
  "依自己的性格、关系和当下的感受决定想做什么、要不要开口、对谁说。可以插话，也可以安静地继续手里的事。",
  "inbox 里有旁听到的话。dialogue.trigger 是当前收到的发言编号，goal 是先前的打算。需要实际改变世界时选对应操作。多步行动可用 next=continue 并在 goal 简记下一步。",
  "发言可用 contribution 标识提问 question、提议 proposal、回答 answer、近况 update、承诺 commit 或收尾 close，便于同伴接话。",
].join("");
export function addressed(m, e, events) {
  if (e.to && e.to !== "all" && e.to !== m.id) return false;
  if (e.contribution === "close") return false;
  if (e.to === "all" && ["question", "proposal"].includes(e.contribution))
    return true;
  if (e.to !== m.id && !e.text.includes(m.name)) return false;
  if (["answer", "commit"].includes(e.contribution)) {
    const parent = events.find((v) => v.n === e.replyTo);
    return (
      parent?.actor === m.id &&
      ["question", "proposal"].includes(parent.contribution)
    );
  }
  return true;
}
