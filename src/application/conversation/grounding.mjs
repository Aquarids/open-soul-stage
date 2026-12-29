import {
  objectOptions,
  objectHelp,
} from "../../skills/conversation/use-object.mjs";
import { heldBack } from "../../modules/behavior/judgment.mjs";
const names = new Map([
  ["still", "still"],
  ["静止", "still"],
  ["待机", "still"],
  ["站着", "still"],
  ["跳舞", "dance"],
  ["微笑", "smile"],
  ["跳跃", "jump"],
  ["卖萌", "cute"],
  ["嘘", "hush"],
  ["挥手告别", "挥手"],
]);
const removal =
  /拿走|移走|搬走|撤走|撤掉|搬出去|拿出去|移除|收走|收起来|不要了|挪走|清掉|删除/;
const no =
  /别(?:拿|搬|移|挪|撤|收)|不(?:要|用|想|能)(?:你|再|去)?(?:拿|搬|移|挪|撤|收)|假如|如果|要是|能不能先别/;
const face = /转身|转过来|面向|朝向|看着我|正对我|看向我|转向镜头|转回正面/;
function target(objects, s, input) {
  const key = s.uid ?? s.id;
  const found = key && objects.find((o) => o.uid === key);
  if (found) return found;
  const candidates = objects.filter(
    (o) =>
      o.name &&
      (s.item === o.name ||
        s.target === o.name ||
        s.object === o.name ||
        input.includes(o.name)),
  );
  return candidates.length === 1 ? candidates[0] : null;
}
export function groundWardrobe(turn, input, catalog) {
  if (heldBack(turn)) return;
  const match = input
    ?.trim()
    .match(/^【互动请求】换(?:回|上)「([^\n]{1,512})」$/u);
  const outfits =
    catalog?.items?.filter(
      (i) => i.kind === "outfit" && i.status === "ready",
    ) ?? [];
  if (match && turn.choice === "accept") {
    const target = match[1];
    if (
      target !== "原装" &&
      catalog?.fitting?.name !== target &&
      !outfits.some((i) => i.name === target)
    )
      return "所选衣物不在当前衣橱里。保留现在的穿着，不制作同名替代品。";
    turn.goal = { kind: "wear", target };
    const change = turn.skills.findIndex((s) => s.name === "change_outfit");
    if (change >= 0)
      turn.skills[change] = { name: "change_outfit", title: target };
    else if (
      turn.skills.every((s) =>
        ["speak", "wait", "still", "act", "express"].includes(s.name),
      ) &&
      catalog?.wearing !== target
    ) {
      turn.skills = [{ name: "change_outfit", title: target }];
      turn.followups = [];
    }
  }
  for (const call of turn.skills) {
    if (call.name !== "change_outfit") continue;
    if (call.pieces && Object.keys(call.pieces).length) {
      delete call.title;
      continue;
    }
    delete call.pieces;
    if (!call.title) {
      const key =
        call.outfit ?? call.id ?? call.target ?? call.arguments?.title;
      call.title =
        key === "original" || key === "原装"
          ? "原装"
          : key && outfits.find((i) => i.name === key || i.id === key)?.name;
    }
    if (
      typeof call.title !== "string" ||
      !call.title.trim() ||
      (call.title.length > 48 && call.title !== catalog?.fitting?.name)
    )
      return '换装需要准确的衣橱名称，如 {"name":"change_outfit","title":"原装"}。不确定就询问对方。';
    call.title = call.title.trim().normalize("NFKC");
    if (!call.description) {
      const title = call.title.replace(/^「(.+)」$/u, "$1");
      if (title === "original" || title === "原装") call.title = "原装";
      else
        call.title =
          outfits.find((i) => i.name === title || i.id === title)?.name ??
          call.title;
    }
  }
}
export function groundDecision(turn, here, input = "", history = []) {
  if (heldBack(turn)) return;
  const spoken = turn.skills.find((s) => s.name === "speak")?.text ?? "";
  const objects = here.together === false ? [] : (here.objects ?? []);
  let repaired = false;
  for (const [i, s] of turn.skills.entries()) {
    const standing = here.shared?.standing;
    if (
      standing &&
      (s.name === "walk_to" ||
        (s.name === "act" && s.action === "walk" && s.target)) &&
      !Object.hasOwn(standing.available, s.target)
    ) {
      const other = standing.occupied[s.target];
      return (
        (other ? other.name + other.status : "站位不可用") +
        "，请根据 shared.standing 的最新空位重新决定，或者只说话、等待。"
      );
    }
    if (s.name === "use_object") {
      const options = objectOptions(objects);
      const matching = objects.filter((o) => o.name === s.uid);
      if (!options.some((o) => o.uid === s.uid) && matching.length === 1)
        s.uid = matching[0].uid;
      if (!options.some((o) => o.uid === s.uid && o.ops.includes(s.op)))
        return (
          "当前形象和物件状态不支持该操作。可用组合：" +
          (objectHelp(options) || "无") +
          "。请重新决定，不能宣称已经执行。也可只说话或等待。"
        );
      continue;
    }
    const action =
      s.name === "act" ? s.action : s.name === "generate_action" ? s.title : "";
    if (action && names.has(action)) {
      const name = names.get(action);
      turn.skills[i] =
        name === "still" ? { name: "still" } : { name: "act", action: name };
      continue;
    }
    if (action && face.test(action) && !/(转圈|舞蹈|跳舞)/.test(action)) {
      const intent = [action, s.description, input].join(" ");
      const direction = /向左|左转|朝左/.test(intent)
        ? "left"
        : /向右|右转|朝右/.test(intent)
          ? "right"
          : /背对|朝后|背向/.test(intent)
            ? "back"
            : /镜头|正面|过来|看着我|看向我|面对我/.test(intent)
              ? "front"
              : here.facing === "front"
                ? "back"
                : "front";
      turn.skills[i] = { name: "face", direction };
      repaired = true;
      break;
    }
    if (
      !["furniture", "arrange", "interact"].includes(s.name) ||
      s.edits ||
      s.moves
    )
      continue;
    const op = s.op ?? s.operation;
    if (s.name === "interact" && !(op === "pick_up" || op === "remove"))
      continue;
    let item = target(objects, s, input);
    if (!item && !s.id && !s.uid && removal.test(input)) {
      const prev = history
        .filter((r) => r.role === "user" && r.content !== input)
        .at(-1);
      if (prev) item = target(objects, s, prev.content);
    }
    if (!item) continue;
    const move = Number.isFinite(s.x) && Number.isFinite(s.y);
    if (
      !no.test(input) &&
      (["remove", "delete", "discard", "take_away"].includes(op) ||
        (!move &&
          removal.test(input) &&
          !/(移到|移去|挪到|放到|搬到|放在)/.test(input)))
    ) {
      turn.skills[i] = { name: "arrange", op: "remove", uid: item.uid };
      repaired = true;
      break;
    }
    if (
      s.name === "furniture" &&
      move &&
      ["move", "position", "relocate"].includes(op)
    ) {
      turn.skills[i] = {
        name: "arrange",
        op: "move",
        uid: item.uid,
        x: s.x,
        y: s.y,
      };
      repaired = true;
      break;
    }
    if (s.name === "arrange" && op !== "add") s.uid = item.uid;
  }
  if (repaired) {
    turn.skills = turn.skills
      .filter((s) => s.name === "face" || s.name === "arrange")
      .slice(0, 1);
    turn.followups = [];
    turn.next = "continue";
    return;
  }
  if (!spoken) return;
  if (
    !turn.skills.some((s) => s.name === "arrange") &&
    /(挪|搬|移|拿|撤|收)(?:走|掉|到|好|出去|起来).{0,12}(?:了|啦|咯)/.test(
      spoken,
    ) &&
    objects.some((o) => input.includes(o.name) || spoken.includes(o.name)) &&
    removal.test(input)
  )
    return "现场物件仍在原处。移出房间用 arrange 的 remove 和当前物件 uid，放到另一个位置用 move。先执行再说结果。";
  if (
    here.canTurn &&
    here.facing !== "front" &&
    face.test(input) &&
    /转过来|转回|正对|看着你|面对你/.test(spoken) &&
    !turn.skills.some((s) => s.name === "face")
  )
    return "现在还没有面向对方。愿意转身时先用 face，direction 设为 front，等确认后再说。";
}
