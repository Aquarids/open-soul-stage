const clamp = (x, l = 0, r = 1) => Math.max(l, Math.min(r, x));
function weight(d, i) {
  const r = d[i],
    g = d[i + 1],
    b = d[i + 2];
  if (
    d[i + 3] < 64 ||
    r < 135 ||
    r <= g ||
    r <= b ||
    g < b - 12 ||
    g - b > 38 ||
    r - g > 82
  )
    return 0;
  return (
    clamp((r - 135) / 50) * clamp((r - g - 3) / 9) * clamp((r - b - 3) / 10)
  );
}
function median(image, l, t, r, b) {
  const { width: w, height: h, data: d } = image;
  const colors = [[], [], []];
  for (let y = Math.max(0, Math.round(t)); y < Math.min(h, b); y += 2)
    for (let x = Math.max(0, Math.round(l)); x < Math.min(w, r); x += 2) {
      const i = 4 * (y * w + x);
      if (weight(d, i) < 0.6) continue;
      for (let k = 0; k < 3; k++) colors[k].push(d[i + k]);
    }
  if (colors[0].length < 16) return;
  return colors.map((a) => a.sort((a, b) => a - b)[a.length >> 1]);
}
export function cheekSample(atlas, rig) {
  const [x, y, , , left, top] = rig.sprite.head,
    [nx, ny] = rig.a.neck;
  const eye = rig.a.eyeL,
    span = rig.a.eyeR[0] - eye[0];
  return median(
    atlas,
    x + nx - left - span * 0.6,
    y + eye[1] - top + span * 0.23,
    x + nx - left + span * 0.6,
    y + ny - top - span * 0.12,
  );
}
export function matchSkin(image, tone, source) {
  if (!tone) return;
  const { width: w, height: h, data: d } = image;
  const base = source ?? median(image, w * 0.28, 0, w * 0.72, h * 0.22);
  if (!base) return;
  const shift = tone.map((n, k) => clamp(n - base[k], -24, 24));
  for (let i = 0; i < d.length; i += 4) {
    const f = weight(d, i);
    if (!f) continue;
    for (let k = 0; k < 3; k++)
      d[i + k] = clamp(d[i + k] + f * shift[k], 0, 255);
  }
  return base;
}
export function matchDirection(image, tone, frame) {
  if (!tone || !frame) return;
  const [l, t, r, b] = frame;
  const { width: w, height: h } = image;
  const base = median(image, l * w, t * h, r * w, b * h);
  if (base) matchSkin(image, tone, base);
}
export function cleanTurnAlpha(data) {
  for (let i = 3; i < data.length; i += 4) {
    const v = data[i];
    data[i] = v <= 36 ? 0 : v >= 216 ? 255 : Math.round(((v - 36) * 255) / 180);
  }
}
