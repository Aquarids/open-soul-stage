const halfLife = {
  warmth: 900,
  energy: 95,
  tension: 210,
  sadness: 480,
  irritation: 180,
  familiarity: 3600,
  novelty: 150,
  weariness: 900,
  anticipation: 720,
  engagement: 720,
  drift: 330,
};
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
export function perceive(state, impulse, at = Date.now(), sensation) {
  const next = settle(state, at);
  if (sensation) {
    const hold = unit(
      (sensation.affinity ?? 0) + (impulse?.attention === "stay" ? 0.65 : 0),
    );
    const fading = (sensation.saturation ?? 0) * (1 - 0.75 * hold);
    const interest = unit(
      hold * 0.65 + (impulse?.attention === "drawn" ? 0.8 : 0),
    );
    const change = unit(
      interest + (sensation.contrast ?? 0) * (1 - fading) * 0.45,
    );
    next.engagement = unit(
      (next.engagement * (1 - fading * 0.55) + change * 0.45) *
        (impulse?.attention === "drift" ? 0.5 : 1),
    );
    next.drift = unit(
      (next.drift * 0.68 +
        fading * 0.47 +
        (impulse?.attention === "drift" ? 0.35 : 0)) *
        (1 - 0.7 * change),
    );
    next.familiarity =
      0.4 * next.familiarity + 0.6 * unit(sensation.familiarity);
    next.weariness = 0.7 * next.weariness + 0.3 * unit(sensation.weariness);
  }
  if (impulse && Object.hasOwn(halfLife, impulse.emotion)) {
    const k = impulse.emotion;
    next[k] = unit(next[k] + unit(impulse.strength) * 0.55);
  }
  return next;
}
export function appraise(state, changes, at = Date.now()) {
  const next = settle(state, at);
  for (const k of ["warmth", "energy", "tension", "sadness"]) {
    const change = changes?.[k];
    if (Number.isFinite(change))
      next[k] = unit(next[k] + Math.max(-0.25, Math.min(0.25, change)));
  }
  return next;
}
export function feeling(state) {
  const { warmth, energy, tension, sadness, irritation } = state;
  return (
    [
      warmth > 0.1 && "亲近",
      energy > 0.1 && "兴奋",
      tension > 0.1 && "紧张",
      sadness > 0.1 && "低落",
      irritation > 0.1 && "不耐烦",
      state.familiarity > 0.35 && "熟悉",
      state.novelty > 0.35 && "新鲜",
      state.weariness > 0.25 && "有些厌倦",
      state.anticipation > 0.1 && "期待",
      state.engagement > 0.35 && "投入",
      state.drift > 0.3 && "有些走神",
    ]
      .filter(Boolean)
      .join("、") || "平静"
  );
}
