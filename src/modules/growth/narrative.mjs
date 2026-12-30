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
  "结合时间、天气、公共地点的人流和故事进度，筛选可发生的事件。天理按需安排 NPC 或环境变化，角色自行决定如何回应。",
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
      { id: "park", people: 0, arriving: 1, visits: 0 },
      { id: "pier", people: 2, arriving: 0, visits: 2 },
    ],
    candidates: [
      { id: "notice", room: "pier", remaining: 75, scope: "world" },
      { id: "breeze", room: "park", remaining: 120, scope: "local" },
    ],
    recent: ["pier"],
  },
];
