import { maxSceneObjects } from "../../modules/world/object-limits.mjs";
const hints = {
  invalid_reply: "请通过工具提交本轮决定。",
  missing_mood: "在工具参数 mood 中填写简短感受。",
  missing_skills: "请调用一个可用工具。想安静时调用 wait。",
  unknown_skill: "只调用已提供的工具，也可以用 find_skill 查找能力。",
  skill_count: "每步最多两个技能，多步操作分轮决定。",
  skill_conflict:
    "查询、等待必须单独调用。睡觉仅可与告别发言组合。不要同时执行两个动作。",
  invalid_speech:
    "发言放在 speak.text 字符串，连续多句放在同一项的 lines 字符串数组。",
};
export class DecisionError extends Error {
  constructor(code) {
    super(hints[code]);
    this.code = code;
  }
}
function invalid(code) {
  throw new DecisionError(code);
}
export function parseTurn(turn, skills, report = () => {}) {
  if (!turn || typeof turn !== "object" || Array.isArray(turn))
    invalid("invalid_reply");
  let calls = turn.skills;
  const repairs = [];
  if (!Array.isArray(calls) || !calls.length) invalid("missing_skills");
  if (
    calls.length > 50 &&
    (calls.length > maxSceneObjects ||
      !calls.every((s) => s?.name === "arrange"))
  )
    invalid("skill_count");
  if (
    !calls.every(
      (s) => s && typeof s.name === "string" && Object.hasOwn(skills, s.name),
    )
  )
    invalid("unknown_skill");
  const requested = calls.filter((c) =>
    ["find_skill", "use_skill", "use_learned"].includes(c.name),
  );
  if (
    requested.length &&
    calls.length > 1 &&
    calls.every(
      (c) =>
        requested.includes(c) || ["speak", "wait", "still"].includes(c.name),
    )
  ) {
    calls = [requested[0]];
    repairs.push("lookup_first");
  }
  const purchase = calls.find(
    (c) => c.name === "furniture" && c.operation === "buy",
  );
  const removal = calls.find(
    (c) =>
      c.name === "arrange" &&
      c.op === "remove" &&
      typeof c.uid === "string" &&
      !c.edits &&
      !c.moves,
  );
  if (
    calls.length === 2 &&
    purchase &&
    removal &&
    !purchase.replaceUid &&
    !purchase.uid
  ) {
    calls = [{ ...purchase, operation: "replace", uid: removal.uid }];
    repairs.push("atomic_replacement");
  }
  const edits = calls.filter(
    (s) => s.name === "arrange" && !s.moves && !s.edits,
  );
  if (
    edits.length > 1 &&
    edits.length <= maxSceneObjects &&
    calls.every((s) => edits.includes(s) || ["speak", "wait"].includes(s.name))
  ) {
    calls = calls.flatMap((s) =>
      s === edits[0]
        ? [{ name: "arrange", edits: edits.map(({ name, ...edit }) => edit) }]
        : edits.includes(s)
          ? []
          : [s],
    );
    repairs.push("group_edits");
  }
  if (
    calls.some((s) => s.name === "arrange") &&
    calls.some((s) => s.name === "wait") &&
    calls.every((s) => ["arrange", "wait", "speak"].includes(s.name))
  ) {
    calls = calls.filter((s) => s.name !== "wait");
    turn.next = "wait";
    repairs.push("arrange_wait");
  }
  const bedtime = calls.filter((s) => s.name === "sleep");
  if (bedtime.length > 1) invalid("skill_conflict");
  const paired =
    bedtime.length === 1 &&
    calls.some((s) => s.name === "speak") &&
    calls.every((s) => ["speak", "sleep", "wait", "still"].includes(s.name));
  if (paired) {
    calls = calls.filter((s) => s.name !== "sleep");
    turn.next = "wait";
    repairs.push("sleep_after_speech");
  }
  const speechOnly = calls.every((s) =>
    ["speak", "wait", "still"].includes(s.name),
  );
  if (typeof turn.mood !== "string" || !turn.mood.trim()) {
    if (!speechOnly || paired) invalid("missing_mood");
    turn.mood = "";
    repairs.push("missing_mood");
  }
  if (
    speechOnly &&
    calls.some((s) => s.name === "speak") &&
    calls.some((s) => s.name !== "speak")
  ) {
    calls = calls.filter((s) => s.name === "speak");
    turn.next = "wait";
    repairs.push("terminal_wait");
  }
  const simpleMotion = ["act", "pose", "express", "face"];
  if (
    calls.some((s) => s.name === "speak") &&
    calls.filter((s) => simpleMotion.includes(s.name)).length === 1 &&
    calls.every(
      (s) =>
        simpleMotion.includes(s.name) ||
        ["speak", "still", "wait"].includes(s.name),
    ) &&
    calls.some((s) => ["wait", "still"].includes(s.name))
  ) {
    calls = calls.filter((s) => !["wait", "still"].includes(s.name));
    turn.next = "wait";
    repairs.push("terminal_wait");
  }
  const pairedMotion =
    calls.filter((s) => s.name !== "speak").length === 1 &&
    calls.some((s) => simpleMotion.includes(s.name));
  if (calls.length > 2 && !speechOnly && !pairedMotion) invalid("skill_count");
  const speech = calls.filter((s) => s.name === "speak");
  turn.followups = [];
  if (speech.length) {
    const lines = [];
    for (const s of speech) {
      const value = s.lines ?? s.text;
      const list = Array.isArray(value) ? value : [value];
      const max = Array.isArray(value) || speech.length > 1 ? 500 : 4000;
      if (
        !list.length ||
        lines.length + list.length > 50 ||
        list.some(
          (v) =>
            typeof v !== "string" ||
            !v.trim() ||
            v.length > max ||
            /<\/?think>/i.test(v),
        )
      )
        invalid("invalid_speech");
      lines.push(...list.map((v) => v.trim()));
    }
    if (speech.length > 1) {
      if (!speechOnly && !pairedMotion) invalid("skill_conflict");
      calls = calls.filter((s) => s.name !== "speak" || s === speech[0]);
      repairs.push("speech_sequence");
    }
    const [first, ...rest] = new Set(lines);
    speech[0].text = first;
    delete speech[0].lines;
    turn.followups = rest;
  }
  const names = new Set(calls.map((s) => s.name));
  if (
    names.size !== calls.length ||
    (names.has("use_object") &&
      calls.some((c) => !["use_object", "speak"].includes(c.name))) ||
    (names.has("sing") &&
      calls.some((s) => !["sing", "act", "pose"].includes(s.name))) ||
    (names.has("compose") &&
      calls.some((s) => !["compose", "act", "pose"].includes(s.name))) ||
    (names.has("request_track") && names.has("speaker")) ||
    calls.filter((s) =>
      [
        "walk_to",
        "pose",
        "act",
        "express",
        "change_outfit",
        "generate_action",
      ].includes(s.name),
    ).length > 1 ||
    (calls.length > 1 &&
      calls.some(
        (s) =>
          skills[s.name].lookup || ["wait", "still", "sleep"].includes(s.name),
      ))
  )
    invalid("skill_conflict");
  turn.skills = paired ? [...calls, ...bedtime] : calls;
  if (repairs.length) report(repairs);
  return turn;
}

export function correctionFor(error, finalAttempt) {
  return (
    "上一步没有执行。" +
    error.message +
    (finalAttempt
      ? "只调用 speak 或 wait，不要宣称任何未完成的行动。"
      : "请重新选择工具。")
  );
}
