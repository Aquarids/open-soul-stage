import { outcome } from "../../modules/behavior/goals.mjs";

export function commitSleep(id, decision, services, queued) {
  if (decision.sleepFor === undefined) return;
  if (queued && !decision.forcedRest) return "superseded";
  const memory = services.memory;
  try {
    if (!memory?.sleeping(id)) {
      const task = memory?.sleep(id, decision.sleepFor, decision.restSpot);
      Promise.resolve(task).catch(() =>
        console.warn("[memory-error]", id, "organize"),
      );
    }
    if (memory?.sleeping(id)) return "done";
  } catch {}
  console.warn("[skill-error]", id, "sleep_not_committed");
  return "failed";
}

export function verifyGoal(goal, services, id) {
  if (!goal) return;
  try {
    return outcome(goal, services, id);
  } catch {
    console.warn("[goal-error]", id, goal.kind, "read_failed");
    return "unavailable";
  }
}

export function assessStep({
  id,
  decision,
  services,
  queued,
  otherQueued = 0,
  receipt,
  goal,
  checks,
  limit,
  atSpeechLimit,
}) {
  if (decision.goal !== undefined) {
    if (JSON.stringify(goal) !== JSON.stringify(decision.goal)) checks = 0;
    goal = decision.goal || undefined;
  }
  const sleep = commitSleep(id, decision, services, queued || otherQueued);
  if (sleep) goal = { kind: "sleep" };
  const status = sleep ?? verifyGoal(goal, services, id);
  const observed = verifyGoal(decision.expected, services, id);
  const effect =
    sleep ??
    (decision.stopReason === "unavailable" && observed === "open"
      ? "failed"
      : observed);
  const timedOut = receipt === "timeout";
  const failedAction =
    !decision.speech &&
    (timedOut || receipt === "unavailable") &&
    decision.action !== "idle";
  const retry =
    status === "open" &&
    decision.stopReason !== "unavailable" &&
    !timedOut &&
    ++checks <= 3;
  const waiting =
    !queued &&
    (((timedOut || decision.wait) && !failedAction && !retry) ||
      limit ||
      atSpeechLimit);
  return {
    goal,
    status,
    effect,
    checks,
    pending: retry ? goal : undefined,
    failedAction,
    waiting,
    asleep: sleep === "done",
  };
}
