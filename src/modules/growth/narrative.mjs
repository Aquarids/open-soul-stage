export function narrativePlan(input) {
  const weight = (b) => b.remaining + (input.recent.at(-1) === b.room ? 30 : 0);
  const order = input.candidates
    .slice()
    .sort((a, b) => weight(a) - weight(b))
    .map((b) => b.id);
  const places = input.places.map((p) => p.id);
  return { order, places, delay: Math.max(30, Math.min(720, input.interval)) };
}
export const narrativeSource =
  "return (" + narrativePlan.toString() + ")(input);";
export const narrativeSpec = [
  "场景与环境",
  "叙事引擎",
  "结合当地时间、天气、最近发生的事件和叙事强度，筛选与排序可发生的环境事件，决定下次推进时间。不得指定角色言行。",
  { delay: [30, 720] },
  {
    day: 2,
    minute: 630,
    mode: "story",
    weather: "clear",
    intensity: "normal",
    interval: 180,
    events: 2,
    places: [
      { id: "park", visits: 0 },
      { id: "pier", visits: 2 },
    ],
    candidates: [
      { id: "notice", room: "pier", remaining: 75, scope: "world" },
      { id: "breeze", room: "park", remaining: 120, scope: "local" },
    ],
    recent: ["pier"],
  },
];
