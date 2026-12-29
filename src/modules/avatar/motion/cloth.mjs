export function hemFit(rig) {
  const rect = rig.sprite.skirt,
    a = rig.a;
  if (!rect || !a.hipL || !a.hipR || !a.kneeL || !a.kneeR) return;
  const [, , w, h, l, t] = rect;
  const hip = (a.hipL[1] + a.hipR[1]) / 2;
  const thigh = (a.kneeL[1] + a.kneeR[1]) / 2 - hip;
  const drop = Math.min(0.54 * h, Math.max(0, hip + 0.38 * thigh - t - h));
  return {
    top: t,
    height: h,
    center: l + w / 2,
    drop,
    flare: Math.min(0.12, (drop / w) * 0.58),
  };
}
export function drape(fit, x, y, lean = 0, swing = 0) {
  const v = Math.min(1, Math.max(0, (y - fit.top) / fit.height));
  const f = v * v * (3 - 2 * v);
  const drift = (lean - swing) * (1 - f);
  const dx = x - fit.center,
    dy = y - fit.top;
  return [x + dx * f * fit.flare - drift * dy, y + fit.drop * f + drift * dx];
}
export function legProjection(hp, kn, an, hip, knee, ankle) {
  const radius = Math.min(kn[1] - hp[1], an[1] - kn[1]) * 0.33;
  if (radius <= 0 || knee[1] <= hip[1] || ankle[1] <= knee[1]) return;
  const mix = (a, b, u) => a + (b - a) * u;
  return (x, y) => {
    const u = Math.max(0, Math.min(1, (y - kn[1] + radius) / (2 * radius))),
      w = u * u * (3 - 2 * u);
    const above = (y - hp[1]) / (kn[1] - hp[1]),
      below = (y - kn[1]) / (an[1] - kn[1]);
    const source =
      y < kn[1] ? mix(hp[0], kn[0], above) : mix(kn[0], an[0], below);
    const target = mix(
      mix(hip[0], knee[0], above),
      mix(knee[0], ankle[0], below),
      w,
    );
    return [
      target + x - source,
      mix(mix(hip[1], knee[1], above), mix(knee[1], ankle[1], below), w),
    ];
  };
}
