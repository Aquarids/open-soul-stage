const halfLife = { warmth: 900, energy: 95, tension: 210, sadness: 480 };
const unit = (n) => Math.min(1, Math.max(0, n));
export function settle(state, at = Date.now()) {
  const elapsed = Math.max(0, at - (state?.at ?? at)) / 1000;
  const out = { at };
  for (const [key, seconds] of Object.entries(halfLife)) {
    const v = unit(state?.[key] || 0) * 2 ** (-elapsed / seconds);
    out[key] = v < 0.001 ? 0 : v;
  }
  return out;
}
export function perceive(state, impulse, at = Date.now()) {
  const next = settle(state, at);
  if (impulse && Object.hasOwn(halfLife, impulse.emotion)) {
    const k = impulse.emotion;
    next[k] = unit(next[k] + unit(impulse.strength) * 0.55);
  }
  return next;
}
export function appraise(state, changes, at = Date.now()) {
  const next = settle(state, at);
  for (const k of Object.keys(halfLife)) {
    const change = changes?.[k];
    if (Number.isFinite(change))
      next[k] = unit(next[k] + Math.max(-0.25, Math.min(0.25, change)));
  }
  return next;
}
export function feeling(state) {
  const { warmth, energy, tension, sadness } = state;
  return (
    [
      warmth > 0.1 && "亲近",
      energy > 0.1 && "兴奋",
      tension > 0.1 && "紧张",
      sadness > 0.1 && "低落",
    ]
      .filter(Boolean)
      .join("、") || "平静"
  );
}
