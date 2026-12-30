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
} from "./tools.mjs";
const strings = array(str),
  numbers = array(num),
  points = array(numbers);
const grade = {
  reason: str,
  issues: array(obj(fields("level slot reason repair"))),
};
const review = { ok: bool, reason: str };
const effect = {
  kind: str,
  color: str,
  density: num,
  speed: num,
  seconds: num,
};
const placement = { x: num, y: num, height: num, mount: str };
const hand = obj(fields("surface thumb"));
const edits = array(obj(fields("find replace")));

const menu = array(
  obj(
    {
      category: oneOf("character", "interaction", "scene", "audio"),
      ...fields("label request input"),
    },
    ["category", "label", "request"],
  ),
);
import { reflectionSpec } from "../../modules/memory/reflection.mjs";
const specs = {
  reflect_experience: reflectionSpec,
  write_diary: [{ title: str, paragraphs: strings }, ["title", "paragraphs"]],
  write_newspaper: [
    { title: str, paragraphs: strings },
    ["title", "paragraphs"],
  ],
  check_connection: [{ ok: bool }, ["ok"]],
  react: [
    {
      attention: oneOf("stay", "drift", "drawn", "neutral"),
      gesture: oneOf("none", "nod", "tilt", "recoil", "avert", "shake"),
      face: oneOf(
        "none",
        "smile",
        "blink",
        "wink",
        "squint",
        "happy",
        "angry",
        "sad",
        "laugh",
        "surprised",
      ),
      emotion: oneOf(
        "neutral",
        "warmth",
        "energy",
        "tension",
        "sadness",
        "irritation",
        "familiarity",
        "novelty",
        "weariness",
        "anticipation",
      ),
      strength: num,
      bubble: str,
    },
    ["gesture", "face", "emotion", "strength"],
  ],
  find_skill: [{ query: str }, ["query"]],
  use_skill: [{ id: str, query: str }, ["id", "query"]],
  plan_environment: [
    {
      ...fields("destination scene description weather effect garment prop"),
      createSet: bool,
      unchanged: bool,
    },
  ],
  organize_memory: [
    {
      summary: str,
      facts: array(
        obj({ ...fields("subject relation object type"), sources: array(int) }),
      ),
    },
    ["summary", "facts"],
  ],
  ask_questions: [
    {
      questions: array(
        obj({ title: str, options: strings }, ["title", "options"]),
      ),
    },
    ["questions"],
  ],
  choose_study: [fields("choice reason topic purpose kind language")],
  develop_extension: [
    {
      ...fields("name description scope usage body"),
      menu,
      permissions: strings,
      events: strings,
      keywords: strings,
      defaults: obj(),
    },
    ["name", "body", "events", "permissions", "keywords"],
  ],
  develop_activity: [
    {
      activity: obj({
        ...fields("name description usage rules analyze"),
        menu,
        keywords: strings,
        size: int,
      }),
      asset: obj({
        name: str,
        description: str,
        theme: obj({
          ...fields(
            "wood edge grid accent first second firstLight secondLight",
          ),
          marks: array(int),
          pitch: num,
        }),
      }),
    },
    ["activity", "asset"],
  ],
  edit_code: [{ edits, summary: str }, ["edits"]],
  edit_program: [
    { patch: array(obj({ op: str, index: int, step: obj() })), summary: str },
    ["patch"],
  ],
  review_art: [review, ["ok"]],
  review_layout: [{ ...review, issues: strings, fix: str }, ["ok"]],
  review_turns: [
    { ...review, side: bool, arcs: array(int), other: strings },
    ["ok"],
  ],
  review_garment: [grade, ["reason", "issues"]],
  review_wardrobe: [{ items: array(obj({ id: int, ...grade })) }, ["items"]],
  repair_garment: [{ ...fields("mode cause method"), slots: strings }],
  repair_body: [{ mode: str, wrist: num, palm: num, reply: str }],
  measure_garment: [
    {
      sleeve: { type: ["number", "null"] },
      legStart: { type: ["number", "null"] },
      hem: { type: ["number", "null"] },
      openShoulder: bool,
      flare: bool,
    },
  ],
  locate_parts: [
    {
      joints: obj(),
      boxes: obj(),
      contours: obj({ accessory: points, tail: points }),
      hem: num,
      error: str,
    },
  ],
  locate_features: [
    fields(
      "eyeL eyeR browL browR nose mouth cornerL cornerR cheekL cheekR jawL jawR chin outerL innerL innerR outerR upperL upperR lowerL lowerR",
      numbers,
    ),
  ],
  inspect_hands: [{ paw: hand, point: hand }, ["paw", "point"]],
  inspect_poses: [{ issue: str, attire: str }, ["issue"]],
  inspect_alignment: [
    { ...fields("status reason detail"), ...fields("x y scale", num) },
  ],
  design_motion: [
    {
      duration: num,
      frames: array(
        obj(
          fields(
            "t bend shift liftL liftR stepL stepR head lean nod smile open closeL closeR gazeX gazeY brow scowl frown pout upperL upperR foreL foreR wristL wristR",
            num,
          ),
        ),
      ),
    },
    ["duration", "frames"],
  ],
  plan_effect: [effect, ["kind"]],
  plan_scene: [
    {
      ...fields("description prompt outlook"),
      weather: strings,
      ambient: obj(effect),
      fixed: strings,
      objects: array(
        obj({
          ...fields("name detail interaction mount depth motion"),
          box: numbers,
        }),
      ),
    },
    ["prompt"],
  ],
  locate_scene: [
    {
      empty: bool,
      indoor: bool,
      floor: num,
      height: num,
      walk: numbers,
      windows: points,
      ground: obj(),
      sky: points,
      trees: array(obj()),
      water: points,
      road: num,
      layers: obj(),
    },
    ["empty", "indoor"],
  ],
  place_item: [{ ...placement, detail: str, motion: str }],
  review_item: [{ ...placement, ...review, repair: str }, ["ok"]],
  calibrate_space: [
    {
      camera: obj(fields("eyeM horizon vanish tilt fov", num)),
      edge: numbers,
      reference: str,
      actorM: num,
      start: numbers,
      target: numbers,
      targetWindow: numbers,
      items: array(
        obj({
          index: int,
          foot: numbers,
          ...fields("heightM widthM depthM contact", num),
        }),
      ),
    },
  ],
};
export function submission(name) {
  const spec = specs[name];
  if (!Array.isArray(spec)) throw Error("未知任务工具 " + name);
  return tool(
    name,
    "按当前任务说明提交结果。只填写工具参数，不要在正文中输出参数。",
    ...spec,
  );
}
