import { setTimeout as sleep } from "node:timers/promises";
import {
  modelFailure,
  retryDelay,
} from "../../application/conversation/recovery.mjs";

const labels = {
  plan: "规划",
  draw: "绘制",
  review: "试摆检视",
  publish: "入库",
  prepare: "场景准备",
};
export function furnitureFailure(phase, code, feedback) {
  return Object.assign(Error("家具" + labels[phase] + "未完成"), {
    phase,
    code,
    feedback,
  });
}

export async function runFurnitureWorkflow({
  plan,
  draw,
  review,
  limit,
  signal,
  report,
  delay = sleep,
}) {
  let phase = "plan",
    spec,
    candidate,
    correction,
    repairs = 0;
  for (;;) {
    signal?.throwIfAborted();
    try {
      if (phase === "plan") {
        spec = await plan(correction);
        if (!spec?.detail?.trim?.())
          throw furnitureFailure(
            phase,
            "invalid_plan",
            "需要给出完整物件方案和摆放坐标",
          );
        phase = candidate ? "review" : "draw";
        continue;
      }
      if (phase === "draw") {
        candidate = await draw(spec, correction);
        phase = "review";
        continue;
      }
      const verdict = await review(spec, candidate, correction);
      signal?.throwIfAborted();
      if (typeof verdict?.ok !== "boolean")
        throw furnitureFailure(phase, "invalid_review", "需要明确的检视结论");
      if (verdict.ok) {
        report({ phase, repairs, result: "passed" });
        return verdict.result;
      }
      const reason =
        typeof verdict.reason === "string"
          ? verdict.reason.slice(0, 200)
          : "试摆未通过";
      const repair = ["layout", "redraw", "impossible"].includes(verdict.repair)
        ? verdict.repair
        : "layout";
      throw furnitureFailure(phase, repair, reason);
    } catch (err) {
      signal?.throwIfAborted();
      const failure = modelFailure(err);
      const code = err.phase ? err.code : failure.reason;
      const feedback = err.phase ? err.feedback : "服务未完成请求";
      const terminal =
        code === "impossible" || !failure.retry || repairs >= limit;
      report({
        phase,
        repairs,
        code,
        status: failure.status,
        result: terminal ? "stopped" : "repairing",
      });
      if (terminal) throw furnitureFailure(phase, code, feedback);
      repairs++;
      if (["layout", "redraw", "alpha"].includes(code)) {
        correction = { issue: code, feedback, previous: spec };
        if (code !== "layout") candidate = undefined;
        phase = "plan";
      } else {
        await delay(retryDelay(failure, repairs), undefined, { signal });
      }
    }
  }
}
