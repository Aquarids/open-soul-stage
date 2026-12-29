const ramp = (x) => {
  const k = Math.max(0, Math.min(1, x));
  return k * k * (3 - 2 * k);
};
export function strideClock(seconds) {
  const left = 4 - seconds;
  const u = Math.max(0, Math.min(1, (seconds - 0.88) / 2.24));
  return {
    u,
    progress: ramp(u),
    look: ramp(seconds / 0.24) * ramp(left / 0.25),
    head: ramp((seconds - 0.035) / 0.32) * ramp((left - 0.035) / 0.32),
    shoulders: ramp((seconds - 0.1) / 0.38) * ramp((left - 0.1) / 0.38),
    hips: ramp((seconds - 0.2) / 0.32) * ramp((left - 0.2) / 0.32),
  };
}
