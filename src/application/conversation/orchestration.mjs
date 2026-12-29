import { heldBack } from "../../modules/behavior/judgment.mjs";
const actions = new Set([
  "inspect_space",
  "diagnose_prop",
  "learn",
  "furniture",
  "travel",
  "rejoin",
  "change_outfit",
  "interact",
  "repair_avatar",
]);
const projectKey = (job) =>
  job.name === "furniture"
    ? JSON.stringify([
        job.name,
        job.operation,
        job.uid,
        job.item,
        job.orientation,
        job.description,
      ])
    : job.name === "interact"
      ? job.name + ":" + job.operation
      : job.name;

export function sleepPlan(turn, event) {
  if (heldBack(turn)) return;
  const explicit = turn.skills.find((s) => s.name === "sleep");
  if (explicit) return explicit;
  if (
    !turn.skills.every((s) =>
      ["speak", "wait", "still", "express", "act", "pose"].includes(s.name),
    )
  )
    return;
  if (turn.goal?.kind === "sleep")
    return { name: "sleep", minutes: turn.goal.minutes };
  if (turn.goal || event.wake || (event.scene && event.scene.fresh !== 1))
    return;
  const request = (event.message ?? "")
    .trim()
    .replace(/[。！!，、,～~呀啦吧啊哦喽了\s]/g, "");
  const inviting =
    /^(?:好|行|嗯|好的|好吧|那|那么|现在|你|咱们|我们|一起|去|该|快|早点|赶紧|先|可以)*(?:睡觉|睡|睡觉去|睡觉觉|睡觉去吧|上床睡觉|就寝)$/.test(
      request,
    );
  const said = [
    turn.skills.find((s) => s.name === "speak")?.text,
    ...turn.followups,
  ]
    .filter(Boolean)
    .join(" ");
  if (
    !inviting ||
    /不睡|不想睡|不困|还没|先别|等会|等下|一会儿再|待会|晚点|明天再|想再|你先睡|你去睡|你睡吧|等我|等你|稍后|过会|再聊|再玩|再看|还想|不打算|睡不着|你自己睡|[?？“「]/.test(
      said,
    )
  )
    return;
  const committed =
    /(?:我们|咱们|我也|我先|我这就|我去|一起|走[，,、 ]*)(?:去)?睡(?:觉|啦|了|吧)|睡觉去|这就睡/.test(
      said,
    );
  if (
    committed ||
    (turn.choice === "accept" &&
      (turn.next !== "continue" || /晚安/.test(said)))
  )
    return { name: "sleep" };
}

export function planProjects(turn, projects, catalog, correction) {
  const jobs = turn.skills.filter((s) => actions.has(s.name));
  if (!jobs.length) return "none";
  const announcement = turn.skills.find((s) => s.name === "speak");
  const changing = jobs.find((s) => s.name === "change_outfit");
  const ready =
    changing &&
    !changing.prepareOnly &&
    (changing.title === "原装" ||
      changing.pieces ||
      (catalog?.fitting && catalog.fitting.name === changing.title) ||
      catalog?.items?.some(
        (i) =>
          i.kind === "outfit" &&
          i.status === "ready" &&
          i.name === changing.title,
      ));
  let calls = jobs.filter((job) => !projects?.has(projectKey(job)));
  for (const kind of [
    "repair_avatar",
    "inspect_space",
    "diagnose_prop",
    "learn",
    "furniture",
    "interact",
  ])
    if (calls.some((s) => s.name === kind))
      calls = calls.filter((s) => s.name === kind);
  if (!calls.length) return "repeat";
  for (const job of calls) projects?.add(projectKey(job));
  if (
    ready &&
    !correction &&
    announcement &&
    calls.length === 1 &&
    calls[0] === changing
  )
    calls.push(announcement);
  turn.skills = calls;
  turn.next = "continue";
  turn.followups = [];
  return "planned";
}

export function schedule(turn, event) {
  const sleep = sleepPlan(turn, event);
  const before = new Set([
    "use_object",
    "daily_life",
    "activity",
    "arrange",
    "walk_to",
    "pose",
    "act",
    "express",
    "change_outfit",
    "generate_action",
  ]);
  const active = turn.skills.filter(
    (s) =>
      s.name !== "sleep" && (!sleep || !["wait", "still"].includes(s.name)),
  );
  const calls = [
    ...active.filter((s) => before.has(s.name)),
    ...active.filter((s) => !before.has(s.name)),
  ];
  if (sleep) calls.push(sleep);
  return {
    calls,
    defer:
      calls.length === 1 &&
      [
        "inspect_space",
        "diagnose_prop",
        "learn",
        "furniture",
        "interact",
        "walk_to",
        "effect",
        "repair_avatar",
      ].includes(calls[0].name),
    sleep: !!sleep,
  };
}
