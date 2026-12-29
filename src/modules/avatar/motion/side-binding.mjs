const smooth = (x) => ((x = Math.max(0, Math.min(1, x))), x * x * (3 - 2 * x));
export function sideLength(frame) {
  const length = frame[18] ?? 530;
  return length - Math.max(0, length - 442) * 0.49;
}
export function bindSideShoulder(image, frames) {
  if (frames[2][7]) return;
  const [body, arm] = frames;
  const { width: w, height: h, data } = image;
  const scale = 800 / ((body[3] - body[1]) * h);
  const x0 =
    (body[0] + 0.69 * (body[2] - body[0])) * w + (body[12] ?? -6) / scale;
  const y0 = body[1] * h + (372 + (body[11] ?? 0)) / scale;
  const length = sideLength(arm);
  const spans =
    arm.length >= 17 ? [arm.slice(6, 10), arm, arm.slice(10, 14)] : [arm];
  const bare = !arm[14];
  for (const [l, t, r, b] of spans) {
    const half = (((r - l) * w * 530) / ((b - t) * h)) * 0.5;
    const anchor = (arm[4] - arm[0]) / (arm[2] - arm[0]);
    const left = x0 - (2 * half * anchor) / scale;
    for (let y = Math.floor(y0); y <= y0 + 125 / scale; y++) {
      const dy = (y - y0) * scale;
      const v = dy / length;
      for (let x = Math.ceil(left); x < left + (2 * half) / scale; x++) {
        if (x < body[0] * w || x >= body[2] * w) continue;
        const u = ((x - left) * scale) / (2 * half);
        const k = 4 * (y * w + x),
          q =
            4 *
            (Math.floor((t + v * (b - t)) * h) * w +
              Math.floor((l + u * (r - l)) * w));
        const alpha = data[q + 3] / 255;
        if (!alpha) continue;
        const shared = 1 - smooth((dy - 65) / 60);
        const skin =
          bare &&
          data[k + 3] > 240 &&
          data[k] > 145 &&
          data[k] > data[k + 2] + 12;
        const weight = alpha * shared * (skin ? smooth((dy - 14) / 54) : 1);
        const prior = (data[k + 3] / 255) * (1 - weight);
        const opacity = weight + prior;
        if (!opacity) continue;
        for (let ch = 0; ch < 3; ch++)
          data[k + ch] =
            (data[q + ch] * weight + data[k + ch] * prior) / opacity;
        data[k + 3] = 255 * opacity;
      }
    }
    for (let y = Math.ceil(t * h); y < (t + (b - t) * 0.23) * h; y++) {
      const dy = ((y / h - t) * length) / (b - t);
      for (let x = Math.ceil(l * w); x < r * w; x++)
        data[(y * w + x) * 4 + 3] *= smooth((dy - 46) / 47);
    }
  }
}
