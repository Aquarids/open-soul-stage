export const widthTolerance = 0.05;
export const bandLabels = ["Head", "Shoulder", "Hip", "Shin"];
export const bandLocations = [0.115, 0.295, 0.52, 0.82];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export function relativeWidths(actual, ref) {
  return ref.map((w, k) => {
    if (
      !Number.isFinite(w) ||
      w <= 0 ||
      !Number.isFinite(actual[k]) ||
      actual[k] <= 0
    )
      throw Error("服装辅助线缺少有效轮廓");
    return actual[k] / w - 1;
  });
}
export async function solveWidths(ref, start, measure, correct, limit) {
  const steps = [];
  let params = { ...start },
    best;
  for (let n = 0; n <= limit; n++) {
    const actual = await measure(params);
    const error = relativeWidths(actual, ref);
    const score = Math.max(...error.map(Math.abs));
    const entry = { actual, error, params, score, pass: n };
    steps.push(entry);
    if (!best || score < best.score) best = entry;
    if (score <= widthTolerance) break;
    const update = correct(
      params,
      error,
      actual.map((v, i) => v - ref[i]),
    );
    if (Object.keys(update).every((k) => update[k] === params[k])) break;
    params = update;
  }
  return {
    ...best,
    before: steps[0].error,
    ref,
    attempts: steps.length - 1,
    passed: best.score <= widthTolerance,
  };
}
export function correctDirection(rear, p, error, delta) {
  const out = { ...p };
  if (Math.abs(error[0]) > 0.03)
    out.height = clamp(p.height / (1 + error[0] * 0.64), 615, 774);
  if (Math.abs(error[1]) > 0.03)
    out.spread = clamp(p.spread / (1 + error[1]), 0.78, 1.22);
  if (rear) {
    out.shoulder = clamp(p.shoulder - delta[2] * 710, 95, 165);
    out.stance = clamp(p.stance - delta[3] * 710, 80, 112);
  } else {
    out.waist = clamp(p.waist / (1 + error[2]), 0.85, 1.15);
    out.stagger = clamp(p.stagger - delta[3] * 710, 2, 37);
  }
  return out;
}
export function correctFront(p, error, delta) {
  return {
    hair: clamp(p.hair / (1 + error[1]), 0.85, 1),
    arm: clamp(p.arm - delta[2] * 1.9, -0.15, 0.09),
    stance: clamp(p.stance - delta[3] * 875, -8, 43),
  };
}
