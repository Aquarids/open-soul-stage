import {
  objectOptions,
  objectHelp,
} from "../../skills/conversation/use-object.mjs";
import { findItem } from "../../modules/world/supplies.mjs";
import { permanent } from "../../modules/workshop/discovery.mjs";
import { workFields, workOptions } from "../../modules/world/work.mjs";
import { lifeFields } from "../../modules/behavior/life.mjs";
import {
  array,
  bool,
  fields,
  int,
  num,
  obj,
  oneOf,
  str,
  tool,
  ToolError,
} from "../../adapters/models/tools.mjs";
const meta = {
  choice: oneOf(
    "accept",
    "decline",
    "later",
    "discuss",
    "verify",
    "initiative",
  ),
  belief: oneOf("supported", "uncertain", "conflict", "subjective", "none"),
  mood: str,
  bubble: str,
  next: oneOf("wait", "continue"),
  idle: str,
  reflex: oneOf("release", "keep"),
  goal: obj({ kind: str, target: str }),
  support: str,
  bond: obj({ delta: int, reason: str }),
  affect: obj(fields("warmth energy tension sadness", num)),
};
const edit = {
  ...fields("op uid item orientation"),
  index: int,
  x: num,
  y: num,
  height: num,
  on: bool,
};
const lookup = { id: str, number: num, query: str };
const observe = { target: str, question: str };
const schema = {
  find_item: findItem.parameters.properties,
  daily_life: {
    ...workFields,
    target: str,
    item: str,
    ...lifeFields,
  },
  speak: { text: str, lines: array(str) },
  wait: {},
  still: {},
  act: { action: str, description: str, target: str },
  express: fields("expression description"),
  posture: { mode: str },
  face: { direction: str },
  stroll: { stop: bool, direction: str, seconds: num },
  inspect_space: {},
  diagnose_prop: { uid: str },
  furniture: fields("operation item description orientation uid replaceUid"),
  arrange: { ...edit, edits: array(obj(edit)), moves: array(obj(edit)) },
  rejoin: {},
  walk_to: { target: str },
  travel: { ...fields("place description"), prepareOnly: bool },
  moon: { full: bool },
  local_weather: { cityId: int, city: str },
  weather: { kind: str },
  effect: { description: str },
  learn: fields("topic kind purpose language"),
  use_skill: lookup,
  use_learned: lookup,
  find_skill: { query: str },
  recall: { query: str },
  sleep: { minutes: num },
  interact: {
    ...fields("operation item description mode id target"),
    offscreen: bool,
    amount: num,
  },
  notebook: {
    ...fields("operation task reason time date at"),
    id: str,
    seconds: int,
    minutes: num,
    important: bool,
  },
  pose: { target: obj(), then: obj(), duration: num },
  speaker: { operation: str, track: str, level: num },
  request_track: { title: str },
  calendar: { date: str, offset: int, list: bool },
  repair_avatar: {},
  current_time: {},
  search_web: { query: str },
  generate_action: fields("kind title description"),
  change_outfit: {
    pieces: obj(),
    createSet: bool,
    title: str,
    description: str,
    prepareOnly: bool,
    retry: bool,
  },
  look: observe,
  listen: observe,
  sing: { lyrics: str },
  compose: { prompt: str },
  watch_video: { question: str, index: int, start: int },
  activity: {
    op: oneOf("start", "move", "pause", "resume", "resign", "leave", "undo"),
    id: str,
    index: int,
  },
};
const labels = {
  speak: "向用户说话。用 text 说一句或 lines 连说几句。",
  wait: "结束本轮并等待新消息。",
  still: "安静待机。",
};
function livingOptions(daily) {
  const actions = [
    "plan",
    ...workOptions(daily.work).keys(),
    ...daily.sources.map((s) => s.op),
  ];
  if (daily.current || daily.pausedActivity) actions.push("stop");
  if (daily.activity?.started && !daily.pausedActivity) actions.push("pause");
  if (daily.activity?.started && daily.activity.mode === "open")
    actions.push("finish");
  if (daily.canResume) actions.push("resume");
  if (daily.activities.length) actions.push("activity");
  if (daily.supplies.length) actions.push("collect");
  if (daily.edibles.length) actions.push("consume");
  if (daily.bag.length && daily.peers.length) actions.push("give");
  if (daily.bag.length && daily.surfaces.some((s) => s.canPlace))
    actions.push("place_item");
  if (daily.surfaces.some((s) => s.canTake)) actions.push("take_item");
  return oneOf(...actions);
}
export function decisionTools(skills, matches, extra, here, round = 0) {
  const options = objectOptions(here?.objects);

  const names = new Set([
    ...permanent,
    ...matches.filter((m) => m.native).map((m) => m.id),
    ...extra,
  ]);
  if (!options.length) names.delete("use_object");
  for (const key of ["daily_life", "find_item"])
    if (here?.daily) names.add(key);
    else names.delete(key);
  if (
    here?.daily &&
    !here.shared?.travelTo &&
    !here.realm?.blockedActions?.includes("travel")
  )
    names.add("travel");
  if (round >= 2) names.delete("find_item");
  const standing = here?.shared?.standing;
  const stations = Object.keys(standing?.available ?? {});
  if ((standing && !stations.length) || here?.shared?.travelTo)
    names.delete("walk_to");
  return [...names]
    .filter((n) => Object.hasOwn(skills, n))
    .map((name) => {
      const skill = skills[name];
      const paired = !(
        skill.lookup ||
        ["speak", "wait", "still", "sing", "compose"].includes(name)
      );
      const object = name === "use_object";
      const description = object
        ? skill.description + " 当前可用：" + objectHelp(options)
        : (labels[name] ?? skill.description ?? name);

      return tool(
        name,
        name === "walk_to" && standing
          ? description +
              " 只选当前空位，可从 shared.standing.beside 选择同伴旁边的站位，也可以不走。"
          : description,
        {
          ...meta,
          ...(object
            ? {
                uid: oneOf(...options.map((o) => o.uid)),
                op: oneOf(...new Set(options.flatMap((o) => o.ops))),
                on: bool,
              }
            : name === "walk_to" && standing
              ? { target: oneOf(...stations) }
              : schema[name]),
          ...(name === "daily_life" ? { op: livingOptions(here.daily) } : {}),
          ...(paired
            ? {
                speech: {
                  type: "string",
                  description: "随动作一起说出的台词，可省略",
                },
              }
            : {}),
        },
        [
          "mood",
          "choice",
          "next",
          ...(name === "use_object" ? ["uid", "op"] : []),
          ...(name === "find_item" ? ["query"] : []),
          ...(name === "daily_life" ? ["op"] : []),
        ],
      );
    });
}
export function decisionFromCalls(calls) {
  if (!Array.isArray(calls) || !calls.length)
    throw new ToolError("missing_tool_call");
  const turn = { skills: [] };
  for (const { name, args } of calls) {
    const params = { name };
    for (const [key, value] of Object.entries(args)) {
      if (Object.hasOwn(meta, key)) {
        if (turn[key] === undefined) turn[key] = value;
        if (
          key === "choice" &&
          ["decline", "later", "discuss", "verify"].includes(value)
        )
          turn.choice = value;
      } else if (key !== "speech" && key !== "name" && key !== "__proto__")
        params[key] = value;
    }
    turn.skills.push(params);
    if (args.speech && name !== "speak")
      turn.skills.push({ name: "speak", text: args.speech });
  }
  return turn;
}
