import { terms } from "../memory/graph.mjs";
const minute = 60000;
export function workload(
  task,
  profile,
  { affect = {}, needs = {}, interruptions = 0 },
) {
  const text = [
    task.intent,
    task.title,
    task.kind === "read" ? "阅读读书" : "",
    task.product,
  ]
    .filter(Boolean)
    .join(" ");
  const likes = profile?.life?.interests ?? "";
  const liked = terms(likes).some((k) => text.includes(k)) ? 1 : 0;
  const fatigue = (needs.fatigue ?? 0) / 100;
  const pressure = Math.max(needs.hunger ?? 0, needs.thirst ?? 0) / 100;
  const interest = Math.min(
    1,
    liked * 0.5 +
      (affect.engagement ?? 0) * 0.5 +
      (affect.anticipation ?? 0) * 0.2,
  );
  const distraction =
    (affect.drift ?? 0) * 0.6 +
    (affect.weariness ?? 0) * 0.4 +
    Math.min(0.45, interruptions * 0.09);
  return { interest, distraction, pressure, fatigue };
}
export function reviewDelay(
  task,
  { interest, distraction, pressure, fatigue },
  used,
) {
  const natural =
    (task.kind === "rest" ? 5 : task.kind === "work" ? 16 : 10) * minute;
  const preference = task.preference ? task.preference * 1000 : natural;
  const pace =
    task.pace === "quick" ? 0.65 : task.pace === "leisurely" ? 1.25 : 1;
  const tired = task.kind === "rest" ? 0.4 * fatigue : -0.5 * fatigue;
  const attention =
    (1 + interest + tired) /
    (1 + pressure + distraction + used / (60 * minute));
  return Math.min(
    60 * minute,
    Math.max(minute, (task.effort ?? 1) * preference * pace * attention),
  );
}
